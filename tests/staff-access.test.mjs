// Runs the real server actions and workspace queries against disposable Postgres.
// No production credentials, accounts, email delivery or data are used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
const nativeRequire = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));

async function fixture() {
  const pg = new PGlite();
  const cache = new Map();
  let currentUser;
  let db;
  const mocks = {
    'server-only': {},
    '@/db': { get db() { return db; } },
    '@/lib/auth': { requireUser: async () => { if (!currentUser) throw Error('Sign in'); return currentUser; } },
    '@/lib/email': { sendEmailOrThrow: async () => {} },
    '@/lib/storage': {},
    '@/lib/site': { siteUrl: async () => 'https://example.test' },
  };
  function load(name) {
    if (name in mocks) return mocks[name];
    if (!name.startsWith('@/')) return nativeRequire(name);
    if (cache.has(name)) return cache.get(name).exports;
    const compiledModule = { exports: {} };
    cache.set(name, compiledModule);
    const source = fs.readFileSync(path.join(root, 'src', name.slice(2) + '.ts'), 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    new Function('require', 'module', 'exports', outputText)(load, compiledModule, compiledModule.exports);
    return compiledModule.exports;
  }
  const schema = load('@/db/schema');
  db = drizzle(pg, { schema });
  await pg.exec(`
    CREATE TABLE "user" (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, email_verified boolean NOT NULL DEFAULT false, image text, created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now());
    CREATE TABLE cellar_group (id text PRIMARY KEY, name text NOT NULL, created_by text NOT NULL REFERENCES "user"(id), created_at timestamp NOT NULL DEFAULT now());
    CREATE TABLE cellar_membership (id text PRIMARY KEY, group_id text NOT NULL REFERENCES cellar_group(id), user_id text NOT NULL REFERENCES "user"(id), role text NOT NULL, site_ids jsonb NOT NULL DEFAULT '[]', created_at timestamp NOT NULL DEFAULT now());
    CREATE UNIQUE INDEX cellar_membership_group_user_idx ON cellar_membership(group_id, user_id);
    CREATE TABLE cellar_invite (id text PRIMARY KEY, group_id text NOT NULL REFERENCES cellar_group(id), email text NOT NULL, name text NOT NULL, role text NOT NULL, site_ids jsonb NOT NULL, token_hash text NOT NULL UNIQUE, invited_by text NOT NULL REFERENCES "user"(id), expires_at timestamp NOT NULL, accepted_at timestamp, created_at timestamp NOT NULL DEFAULT now());
    CREATE TABLE cellar_workspace (group_id text PRIMARY KEY REFERENCES cellar_group(id), payload jsonb NOT NULL, revision integer NOT NULL DEFAULT 1, updated_at timestamp NOT NULL DEFAULT now());
  `);
  // Apply the same additive migration used by the previous live approval version.
  await pg.exec(fs.readFileSync(path.join(root, 'migrations/0002_admin_join_requests.sql'), 'utf8'));
  const workspace = load('@/lib/cellar-workspace');
  const actions = load('@/app/cellar-actions');
  const accounts = ['admin', 'staff', 'otherAdmin', 'wrongEmail'].map(id => ({ id, name: id, email: `${id}@example.test`, emailVerified: false }));
  await db.insert(schema.user).values(accounts);
  await db.insert(schema.cellarGroup).values([{ id: 'group', name: 'Our pubs', createdBy: 'admin' }, { id: 'other', name: 'Other pubs', createdBy: 'otherAdmin' }]);
  await db.insert(schema.cellarMembership).values([{ id: 'adminMember', userId: 'admin', groupId: 'group', role: 'Group Admin', siteIds: ['pub'] }, { id: 'otherMember', userId: 'otherAdmin', groupId: 'other', role: 'Group Admin', siteIds: ['otherPub'] }]);
  const payload = workspace.emptyCellarPayload();
  payload.data.sites = [{ id: 'pub', name: 'Assigned pub' }, { id: 'privatePub', name: 'Unassigned pub' }];
  await db.insert(schema.cellarWorkspace).values({ groupId: 'group', payload });
  const token = 'a'.repeat(64);
  await db.insert(schema.cellarInvite).values({ id: 'invite', groupId: 'group', email: 'staff@example.test', name: 'Staff', role: 'Bar Supervisor', siteIds: ['pub'], tokenHash: createHash('sha256').update(token).digest('hex'), invitedBy: 'admin', expiresAt: new Date(Date.now() + 86400000) });
  return { pg, db, schema, workspace, actions, token, as: id => { currentUser = accounts.find(account => account.id === id); } };
}

async function withFixture(fn) { const f = await fixture(); try { await fn(f); } finally { await f.pg.close(); } }

test('request → admin approval → only assigned pubs; existing pending requests survive a release', () => withFixture(async f => {
  f.as('staff');
  assert.equal((await f.actions.acceptCellarInvite(f.token)).status, 'pending');
  await f.actions.acceptCellarInvite(f.token);
  assert.equal((await f.db.select().from(f.schema.cellarJoinRequest)).length, 1, 'reopening a link must not duplicate requests');
  assert.equal(await f.workspace.getCellarMembership('staff'), null, 'requesting must not grant access');
  await assert.rejects(f.actions.createCellarGroup('Accidental new group'), /waiting for admin approval/);
  f.as('admin');
  const [request] = await f.actions.listCellarJoinRequests('group');
  assert.equal(request.emailVerified, false);
  assert.deepEqual(request.siteIds, ['pub']);
  const roster = await f.actions.reviewCellarJoinRequest('group', request.id, true);
  assert.equal(roster.find(person => person.email === 'staff@example.test').status, 'Active');
  const member = await f.workspace.getCellarMembership('staff');
  assert.equal(member.role, 'Bar Supervisor');
  assert.deepEqual(member.siteIds, ['pub']);
  const snapshot = await f.workspace.readCellarSnapshot(member, 'staff');
  assert.deepEqual(snapshot.data.sites.map(site => site.id), ['pub']);
  assert.equal((await f.actions.listCellarJoinRequests('group')).length, 0);
  assert.equal((await f.db.select().from(f.schema.user).where(eq(f.schema.user.id, 'staff')))[0].emailVerified, false, 'approval is not email verification');
  f.as('staff');
  assert.equal((await f.actions.acceptCellarInvite(f.token)).status, 'joined');
}));

test('non-admins and other groups cannot list or approve requests', () => withFixture(async f => {
  f.as('staff'); await f.actions.acceptCellarInvite(f.token);
  const [request] = await f.db.select().from(f.schema.cellarJoinRequest);
  for (const actor of ['staff', 'otherAdmin']) {
    f.as(actor);
    await assert.rejects(f.actions.listCellarJoinRequests('group'), /Only a Group Admin/);
    await assert.rejects(f.actions.reviewCellarJoinRequest('group', request.id, true), /Only a Group Admin/);
  }
  f.as('otherAdmin');
  await assert.rejects(f.actions.reviewCellarJoinRequest('other', request.id, true), /does not belong/);
  assert.equal(await f.workspace.getCellarMembership('staff'), null);
}));

test('wrong email, expired invites and rejection never grant pub access', () => withFixture(async f => {
  f.as('wrongEmail'); await assert.rejects(f.actions.acceptCellarInvite(f.token), /exact email/);
  f.as('staff'); await f.actions.acceptCellarInvite(f.token);
  const [request] = await f.db.select().from(f.schema.cellarJoinRequest);
  await f.db.update(f.schema.cellarInvite).set({ expiresAt: new Date(0) });
  f.as('admin');
  await assert.rejects(f.actions.reviewCellarJoinRequest('group', request.id, true), /expired/);
  assert.equal(await f.workspace.getCellarMembership('staff'), null);
  await f.actions.reviewCellarJoinRequest('group', request.id, false);
  assert.equal((await f.db.select().from(f.schema.cellarJoinRequest)).length, 0, 'reject cancels pending request');
  f.as('staff'); await assert.rejects(f.actions.acceptCellarInvite(f.token), /exact email/);
}));

test('approval uses current invitation assignments and rejects removed pubs or changed emails', () => withFixture(async f => {
  f.as('staff'); await f.actions.acceptCellarInvite(f.token);
  const [request] = await f.db.select().from(f.schema.cellarJoinRequest);
  f.as('admin');
  await f.db.update(f.schema.cellarInvite).set({ siteIds: ['removedPub'] });
  await assert.rejects(f.actions.reviewCellarJoinRequest('group', request.id, true), /no longer exist/);
  await f.db.update(f.schema.cellarInvite).set({ siteIds: ['privatePub'], role: 'Site Manager' });
  await f.db.update(f.schema.user).set({ email: 'changed@example.test' }).where(eq(f.schema.user.id, 'staff'));
  await assert.rejects(f.actions.reviewCellarJoinRequest('group', request.id, true), /changed/);
  await f.db.update(f.schema.user).set({ email: 'staff@example.test' }).where(eq(f.schema.user.id, 'staff'));
  await f.actions.reviewCellarJoinRequest('group', request.id, true);
  assert.deepEqual((await f.workspace.getCellarMembership('staff')).siteIds, ['privatePub']);
  assert.equal((await f.workspace.getCellarMembership('staff')).role, 'Site Manager');
}));

// Exercise actual component output/handlers with mocked hooks, not a browser.
function component(name, overrides) {
  const compiledModule = { exports: {} };
  const jsx = (type, props) => ({ type, props });
  const defaults = {
    react: { useState: initial => [initial, () => {}], useMemo: fn => fn() },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/lib/cellar-data': { roles: ['Group Admin', 'Site Manager', 'Bar Supervisor'] },
    '@/lib/cellar-utils': { formatQuantity: String, downloadCsv: () => {} },
  };
  const requireMock = id => {
    if (id in overrides) return overrides[id];
    if (id in defaults) return defaults[id];
    return new Proxy({}, { get: (_, key) => key === '__esModule' ? true : key });
  };
  const source = fs.readFileSync(path.join(root, 'src/components/cellar-book', name + '.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  new Function('require', 'module', 'exports', outputText)(requireMock, compiledModule, compiledModule.exports);
  return compiledModule.exports.default;
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
}

test('admin Team view always includes the approval panel, non-admin view never does', () => {
  const Panel = Symbol('JoinRequestsPanel');
  let role = 'Group Admin';
  const refreshTeam = () => {};
  const Team = component('TeamView', {
    '@/components/cellar-book/JoinRequestsPanel': { __esModule: true, default: Panel },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { users: [], sites: [] }, role, groupId: 'group', refreshTeam, canDo: () => true }) },
  });
  const panel = nodes(Team()).find(node => node.type === Panel);
  assert.ok(panel, 'admin approval UI must not disappear in another product release');
  assert.equal(panel.props.groupId, 'group');
  assert.equal(panel.props.onApproved, refreshTeam);
  role = 'Site Manager';
  assert.equal(nodes(Team()).some(node => node.type === Panel), false);
});

test('staff registration returns to the original private invitation, not new-group setup', async () => {
  let index = 0;
  let destination;
  let callback;
  const SignIn = component('SignInView', {
    react: { useState: initial => [index++ === 0 ? true : initial, () => {}] },
    '@/lib/auth-client': { signUp: { email: async input => { callback = input.callbackURL; return {}; } } },
  });
  const previousWindow = global.window;
  global.window = { location: { replace: value => { destination = value; } } };
  try {
    const nextPath = '/invite/accept?token=' + 'a'.repeat(64);
    const form = nodes(SignIn({ nextPath, googleEnabled: false })).find(node => node.type === 'form');
    await form.props.onSubmit({ preventDefault() {} });
    assert.equal(callback, nextPath);
    assert.equal(destination, nextPath);
  } finally { global.window = previousWindow; }
});
