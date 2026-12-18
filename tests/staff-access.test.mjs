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
  const cookieValues = new Map();
  let db;
  const mocks = {
    'server-only': {},
    'next/headers': { cookies: async () => ({ get: name => cookieValues.has(name) ? { value: cookieValues.get(name) } : undefined, set: (name, value) => cookieValues.set(name, value) }) },
    '@/db': { get db() { return db; } },
    '@/lib/auth': { getUser: async () => currentUser, requireUser: async () => { if (!currentUser) throw Error('Sign in'); return currentUser; } },
    '@/lib/email': { sendEmailOrThrow: async () => {} },
    '@/lib/storage': { createUploadUrl: async () => ({ uploadUrl: 'https://example.test/upload', publicUrl: 'https://example.test/photo' }) },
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
  await pg.exec(fs.readFileSync(path.join(root, 'migrations/0003_global_admin_access.sql'), 'utf8'));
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
  return { load, pg, db, schema, workspace, actions, scanActions: load('@/app/actions'), token, cookieValues, as: id => { currentUser = accounts.find(account => account.id === id); } };
}

async function withFixture(fn) { const f = await fixture(); try { await fn(f); } finally { await f.pg.close(); } }

function reviewedTestCount(f, original) {
  const progress = f.load('@/lib/cellar-count-progress');
  let count = { ...original, progress: original.progress ?? {} };
  for (const area of progress.countAreas(count)) for (const id of Object.keys(count.quantities)) {
    if (!count.excludedProductIds?.includes(id)) count = progress.markCountChecked(count, area.id, id, true);
  }
  return { ...count, completionReview: progress.countReviewKey(count), largeVarianceAcknowledgement: progress.countReviewKey(count) };
}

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
  return compiledModule.exports.default ?? compiledModule.exports.CellarBookProvider;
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

async function withOwner(id, fn) {
  const priorId = process.env.CELLARBOOK_OWNER_USER_ID;
  const priorEmail = process.env.CELLARBOOK_OWNER_EMAIL;
  process.env.CELLARBOOK_OWNER_USER_ID = id;
  process.env.CELLARBOOK_OWNER_EMAIL = 'admin@example.test';
  try { await fn(); } finally {
    if (priorId === undefined) delete process.env.CELLARBOOK_OWNER_USER_ID; else process.env.CELLARBOOK_OWNER_USER_ID = priorId;
    if (priorEmail === undefined) delete process.env.CELLARBOOK_OWNER_EMAIL; else process.env.CELLARBOOK_OWNER_EMAIL = priorEmail;
  }
}

test('configured owner creates an empty second organisation, switches back and retains the existing records', () => withFixture(f => withOwner('admin', async () => {
  f.as('admin');
  const before = await f.actions.getCellarSnapshot('group');
  const created = await f.actions.createCellarGroup('World Famous Dive Bars pubs');
  assert.notEqual(created.groupId, 'group');
  assert.equal(f.cookieValues.get(f.workspace.ACTIVE_ORGANISATION_COOKIE), created.groupId);
  const memberships = await f.workspace.getCellarMemberships('admin');
  assert.equal(memberships.length, 2);
  assert.equal(memberships.find(m => m.groupId === created.groupId).groupName, 'World Famous Dive Bars pubs');
  const fresh = await f.actions.getCellarSnapshot(created.groupId);
  for (const field of ['sites', 'products', 'suppliers', 'documents', 'stockCounts']) {
    if (field in fresh.data) assert.deepEqual(fresh.data[field], [], `${field} must start empty`);
  }
  assert.equal(fresh.role, 'Group Admin');
  await f.actions.switchCellarOrganisation('group');
  assert.equal((await f.workspace.getCellarMembership('admin')).groupId, 'group');
  assert.deepEqual(await f.actions.getCellarSnapshot('group'), before);
  assert.deepEqual((await f.db.select().from(f.schema.user).where(eq(f.schema.user.id, 'admin')))[0].emailVerified, false);
  await f.actions.switchCellarOrganisation(created.groupId);
  assert.equal((await f.workspace.getCellarMembership('admin')).groupId, created.groupId);
})));

test('organisation cookie is only a preference; inaccessible reads, saves and switching are rejected', () => withFixture(async f => {
  f.as('admin');
  f.cookieValues.set(f.workspace.ACTIVE_ORGANISATION_COOKIE, 'other');
  assert.equal(await f.workspace.getCellarMembership('admin'), null);
  await assert.rejects(f.actions.switchCellarOrganisation('other'), /access/);
  await assert.rejects(f.actions.getCellarSnapshot('other'), /pub group/);
  await assert.rejects(f.actions.saveCellarSnapshot(f.workspace.emptyCellarPayload(), 1, 'other'), /access/);
  for (const id of ['', undefined]) {
    await assert.rejects(f.actions.switchCellarOrganisation(id), /organisation/);
    await assert.rejects(f.actions.getCellarSnapshot(id), /organisation/);
  }
}));

test('stale tab saves and invites remain bound to its rendered organisation after switching', () => withFixture(f => withOwner('admin', async () => {
  f.as('admin');
  const created = await f.actions.createCellarGroup('Second group');
  const original = await f.actions.getCellarSnapshot('group');
  const changed = { ...original, data: { ...original.data, threshold: original.data.threshold + 1 } };
  await f.actions.saveCellarSnapshot(changed, original.revision, 'group');
  assert.equal((await f.actions.getCellarSnapshot('group')).data.threshold, changed.data.threshold);
  assert.notEqual((await f.actions.getCellarSnapshot(created.groupId)).data.threshold, changed.data.threshold);
  await f.actions.createCellarInvite({ name: 'Staff', email: 'staff@example.test', role: 'Site Manager', siteIds: ['privatePub'] }, 'group');
  const [invite] = await f.db.select().from(f.schema.cellarInvite).where(eq(f.schema.cellarInvite.email, 'staff@example.test'));
  assert.equal(invite.groupId, 'group');
  assert.deepEqual(invite.siteIds, ['privatePub']);
  assert.equal(f.cookieValues.get(f.workspace.ACTIVE_ORGANISATION_COOKIE), created.groupId);
})));

test('staff in another organisation can request and receive membership without losing existing access', () => withFixture(async f => {
  f.as('staff');
  await f.db.insert(f.schema.cellarMembership).values({ id: 'staffOther', groupId: 'other', userId: 'staff', role: 'Bar Supervisor', siteIds: ['otherPub'] });
  assert.equal((await f.actions.acceptCellarInvite(f.token)).status, 'pending');
  f.as('admin');
  const [request] = await f.actions.listCellarJoinRequests('group');
  await f.actions.reviewCellarJoinRequest('group', request.id, true);
  assert.equal((await f.workspace.getCellarMemberships('staff')).length, 2);
  f.as('staff');
  assert.equal((await f.actions.acceptCellarInvite(f.token)).status, 'joined');
  assert.equal((await f.workspace.getCellarMembership('staff')).groupId, 'group');
  await f.actions.switchCellarOrganisation('other');
  assert.equal((await f.workspace.getCellarMembership('staff')).groupId, 'other');
}));

test('creation requires the configured owner and never imports another organisation records', () => withFixture(f => withOwner('admin', async () => {
  f.as('otherAdmin');
  await assert.rejects(f.actions.createCellarGroup('Unauthorised'), /configured platform owner/);
  f.as('admin');
  await assert.rejects(f.actions.createCellarGroup('Copy', f.workspace.emptyCellarPayload()), /start empty/);
  assert.equal((await f.workspace.getCellarMemberships('admin')).length, 1);
})));

test('organisation UI uses the supplied name and switches only after the server authorises access', async () => {
  let index = 0;
  let submitted;
  let switched;
  let destination;
  let deny = false;
  const View = component('OrganisationsView', {
    react: { useState: initial => [index++ === 0 ? initial : initial, () => {}] },
    '@/app/cellar-actions': {
      createCellarGroup: async name => { submitted = name; return { success: true, groupId: "new" }; },
      switchCellarOrganisation: async id => { if (deny) throw Error('No access'); switched = id; },
    },
  });
  const previousWindow = global.window;
  global.window = { location: { replace: value => { destination = value; } } };
  try {
    const tree = View({ organisations: [{ id: 'group', name: 'Existing group', role: 'Group Admin' }], activeId: 'group', canCreate: true, ownerNeedsVerification: false, memberId: 'admin', memberEmail: 'admin@example.test', initialName: 'World Famous Dive Bars pubs' });
    await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(submitted, 'World Famous Dive Bars pubs');
    assert.equal(destination, '/');
    destination = undefined;
    const open = nodes(tree).find(node => node.props?.children === 'Open');
    await open.props.onClick();
    assert.equal(switched, 'group');
    assert.equal(destination, '/');
    destination = undefined;
    deny = true;
    await open.props.onClick();
    assert.equal(destination, undefined, 'no navigation after rejected switch');
  } finally { global.window = previousWindow; }
});

test('legacy single-account index rolls creation back safely; reviewed migration preserves memberships and enables a second organisation', () => withFixture(f => withOwner('admin', async () => {
  f.as('admin');
  await f.pg.exec('CREATE UNIQUE INDEX cellar_membership_user_idx ON cellar_membership(user_id)');
  const groupsBefore = await f.db.select().from(f.schema.cellarGroup);
  const membersBefore = await f.db.select().from(f.schema.cellarMembership);
  assert.match((await f.actions.createCellarGroup('World Famous Dive Bars pubs')).error, /migration 0001/);
  assert.deepEqual(await f.db.select().from(f.schema.cellarGroup), groupsBefore);
  assert.deepEqual(await f.db.select().from(f.schema.cellarMembership), membersBefore);
  const sql = fs.readFileSync(path.join(root, 'migrations/0001_multiple_organisations.sql'), 'utf8');
  await f.pg.exec(sql);
  await f.pg.exec(sql);
  assert.deepEqual(await f.db.select().from(f.schema.cellarMembership), membersBefore);
  const created = await f.actions.createCellarGroup('World Famous Dive Bars pubs');
  assert.equal((await f.workspace.getCellarMembership('admin', created.groupId)).role, 'Group Admin');
  assert.deepEqual((await f.actions.getCellarSnapshot('group')).data.sites.map(site => site.id), ['pub', 'privatePub']);
})));

test('staff management and photo uploads use the explicit group, rejecting foreign groups and pubs', () => withFixture(async f => {
  f.as('staff'); await f.actions.acceptCellarInvite(f.token);
  f.as('admin'); const [request] = await f.actions.listCellarJoinRequests('group');
  await f.actions.reviewCellarJoinRequest('group', request.id, true);
  const member = await f.workspace.getCellarMembership('staff', 'group');
  f.cookieValues.set(f.workspace.ACTIVE_ORGANISATION_COOKIE, 'other');
  await f.actions.updateCellarMember({ id: member.id, role: 'Site Manager', siteIds: ['pub'] }, 'group');
  assert.equal((await f.workspace.getCellarMembership('staff', 'group')).role, 'Site Manager');
  await assert.rejects(f.actions.updateCellarMember({ id: member.id, role: 'Group Admin', siteIds: ['pub'] }, 'other'), /Group Admin/);
  await assert.rejects(f.actions.removeCellarMember(member.id, 'other'), /Group Admin/);
  const upload = { filename: 'test.jpg', contentType: 'image/jpeg', size: 32, siteId: 'pub', documentType: 'Delivery note' };
  assert.ok((await f.actions.startCellarPhotoUpload(upload, 'group')).uploadUrl);
  await assert.rejects(f.actions.startCellarPhotoUpload(upload, 'other'), /pub group/);
  await assert.rejects(f.actions.startCellarPhotoUpload({ ...upload, siteId: 'foreignPub' }, 'group'), /can’t upload/);
}));

test('document scanning is disabled for every caller without reading files or calling external services', async () => {
  const source = fs.readFileSync(path.join(root, 'src/app/actions.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(() => { throw Error('Disabled scanning must not load auth, database or provider code'); }, mod, mod.exports);
  const previousFetch = global.fetch;
  global.fetch = () => { throw Error('Scanning must not send network requests'); };
  try {
    const form = new FormData();
    form.set('groupId', 'group');
    form.set('file', new File(['paperwork'], 'delivery.pdf', { type: 'application/pdf' }));
    for (const input of [undefined, form]) {
      assert.match((await mod.exports.scanSupplierDocument(input)).error, /unavailable for now/);
    }
  } finally { global.fetch = previousFetch; }
});

test('Dive Bars theme applies immediately, reaches portals and cleans up for the amber organisation', () => {
  let cleanup;
  const attrs = new Map();
  const previousDocument = global.document;
  global.document = { body: {
    getAttribute: key => attrs.get(key) ?? null,
    setAttribute: (key, value) => attrs.set(key, value),
    removeAttribute: key => attrs.delete(key),
  } };
  const Theme = component('OrganisationTheme', { react: { useEffect: fn => { cleanup = fn(); } } });
  try {
    const dive = Theme({ groupName: ' World Famous Dive Bars ', children: 'workspace' });
    assert.equal(dive.props['data-cellar-theme'], 'dive-bars');
    assert.equal(attrs.get('data-cellar-theme'), 'dive-bars', 'body portals must use the active brand');
    cleanup();
    assert.equal(attrs.has('data-cellar-theme'), false, 'brand must not leak after unmount');
    const longer = Theme({ groupName: 'WORLD FAMOUS DIVE BARS PUBS', children: 'workspace' });
    assert.equal(longer.props['data-cellar-theme'], 'dive-bars');
    cleanup();
    const amber = Theme({ groupName: 'Existing pub group', children: 'workspace' });
    assert.equal(amber.props['data-cellar-theme'], 'amber');
    assert.equal(attrs.get('data-cellar-theme'), 'amber');
    cleanup();
    const unrelated = Theme({ groupName: 'World Famous Dive Bars pubs customer', children: 'workspace' });
    assert.equal(unrelated.props['data-cellar-theme'], 'amber', 'only the exact normalized organisation name is branded');
    cleanup();
  } finally { global.document = previousDocument; }
});

test('actual Dive Bars CSS tokens meet text and control contrast thresholds without overriding amber root', () => {
  const css = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8');
  const block = css.match(/\[data-cellar-theme="dive-bars"\]\s*\{([^}]+)\}/)[1];
  const tokens = Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/g)].map(match => [match[1], match[2]]));
  function luminance(hex) {
    const channels = hex.slice(1).match(/../g).map(c => parseInt(c, 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
    return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  }
  function contrast(fg, bg) { const a = luminance(fg), b = luminance(bg); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); }
  for (const [fg, bg] of [
    ['--foreground', '--background'], ['--card-foreground', '--card'],
    ['--muted-foreground', '--muted'], ['--popover-foreground', '--popover'],
    ['--primary', '--card'], ['--brand-action-foreground', '--brand-amber'],
    ['--brand-action-foreground', '--brand-amber-hover'], ['--sidebar-foreground', '--sidebar'],
    ['--sidebar-accent-foreground', '--sidebar-accent'], ['--accent-foreground', '--accent'],
  ]) assert.ok(contrast(tokens[fg], tokens[bg]) >= 4.5, `${fg} / ${bg} needs 4.5:1`);
  assert.ok(contrast(tokens['--input'], tokens['--card']) >= 3);
  assert.ok(contrast('#fca5a5', tokens['--sidebar']) >= 4.5);
  assert.equal((css.match(/:root\s*\{/g) ?? []).length, 1);
  const rootBlock = css.match(/:root\s*\{([^}]+)\}/)[1];
  assert.match(rootBlock, /--brand-amber: #e88916;/, 'existing organisation amber must remain unchanged');
  const button = fs.readFileSync(path.join(root, 'src/components/ui/button.tsx'), 'utf8');
  assert.ok(button.includes('var(--brand-action-foreground,var(--foreground))'), 'red buttons need white text, amber buttons keep existing foreground fallback');
});

test('workspace shell mounts the theme boundary with the authenticated snapshot organisation name', () => {
  const Boundary = Symbol('OrganisationTheme');
  const Shell = component('CellarBookShell', {
    '@/components/cellar-book/OrganisationTheme': { __esModule: true, default: Boundary },
  });
  for (const groupName of ['World Famous Dive Bars', 'World Famous Dive Bars pubs', 'Existing pub group']) {
    const tree = Shell({ snapshot: { groupName }, children: 'stock book' });
    assert.equal(tree.type, Boundary);
    assert.equal(tree.props.groupName, groupName);
  }
});

async function catalogueFixture(f) {
  const source = f.workspace.emptyCellarPayload();
  source.data.sites = [{ id: 'pub', name: 'Good Chem pub' }];
  source.data.suppliers = [{ id: 'supplier', name: 'Test supplier', categories: ['Draught'], sites: ['pub'], accountNumber: 'PRIVATE-ACCOUNT', spend: 1500, lastDelivery: '2026-11-15', alert: 'Source only' }];
  source.data.products = [
    { id: 'beer', name: 'Beer', category: 'Draught', draughtType: 'Draught beer', pack: '50L', unit: 'keg', cost: 125.75, par: 3, parBySite: { pub: 4 }, stock: { pub: 5 }, opening: { pub: 2 }, supplierId: 'supplier', containerMl: 50000 },
    { id: 'recipe-product', name: 'House mix', recipeId: 'recipe', category: 'Cocktail mixes', pack: 'ml', unit: 'ml', cost: 2, par: 0, stock: {}, opening: {}, supplierId: 'supplier' },
  ];
  source.data.documents = [{ id: 'old-document', siteId: 'pub' }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload: source }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  const destination = f.workspace.emptyCellarPayload();
  destination.data.sites = [{ id: 'dive-pub', name: 'Dive pub' }];
  destination.operations = { ...destination.operations, wastage: [{ id: 'keep-destination-record' }] };
  await f.db.insert(f.schema.cellarWorkspace).values({ groupId: 'other', payload: destination, revision: 5 });
  await f.db.insert(f.schema.cellarMembership).values({ id: 'adminOther', groupId: 'other', userId: 'admin', role: 'Group Admin', siteIds: ['dive-pub'] });
}

test('catalogue copy preserves cost/pack details with new IDs, zero balances and no source history', () => withFixture(async f => {
  await catalogueFixture(f); f.as('admin');
  const beforeSource = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  const [beforeTarget] = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'other'));
  const result = await f.actions.copyCellarCatalogue('group', 'other');
  assert.deepEqual(result, { suppliers: 1, products: 1, skipped: 1 });
  const [target] = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'other'));
  assert.equal(target.revision, 6);
  const [supplier] = target.payload.data.suppliers;
  const [product] = target.payload.data.products;
  assert.notEqual(supplier.id, 'supplier'); assert.notEqual(product.id, 'beer');
  assert.equal(product.supplierId, supplier.id);
  assert.equal(product.cost, 125.75); assert.equal(product.pack, '50L'); assert.equal(product.containerMl, 50000);
  assert.deepEqual(product.stock, {}); assert.deepEqual(product.opening, {}); assert.equal(product.par, 0);
  assert.equal(product.parBySite, undefined); assert.equal(product.recipeId, undefined);
  assert.equal(supplier.accountNumber, ''); assert.equal(supplier.spend, 0); assert.deepEqual(supplier.sites, []);
  assert.equal(supplier.alert, undefined);
  assert.deepEqual(target.payload.data.documents, []);
  assert.deepEqual(target.payload.operations, beforeTarget.payload.operations);
  assert.deepEqual(target.payload.data.sites, beforeTarget.payload.data.sites);
  assert.deepEqual(await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group')), beforeSource);
  assert.match((await f.actions.copyCellarCatalogue('group', 'other')).error, /not empty/);
  assert.deepEqual(await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'other')), [target]);
}));

test('copy requires admin membership in both explicit organisations and rejects self-copy', () => withFixture(async f => {
  await catalogueFixture(f);
  for (const actor of ['staff', 'otherAdmin']) {
    f.as(actor);
    assert.match((await f.actions.copyCellarCatalogue('group', 'other')).error, /Group Admin in both/);
  }
  f.as('admin');
  assert.match((await f.actions.copyCellarCatalogue('group', 'group')).error, /different/);
  assert.match((await f.actions.copyCellarCatalogue('', 'other')).error, /different/);
  const [destination] = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'other'));
  assert.deepEqual(destination.payload.data.products, []);
}));

test('catalogue UI confirms exact source/destination and does not copy when confirmation is cancelled', async () => {
  let calls = 0; let confirmation; let confirmed = false;
  const previousWindow = global.window;
  global.window = { confirm: message => { confirmation = message; return confirmed; } };
  function render() {
    let index = 0;
    const View = component('OrganisationsView', {
      react: { useState: initial => { const n = index++; return [n === 3 ? 'group' : n === 4 ? 'other' : initial, () => {}]; } },
      '@/app/cellar-actions': { copyCellarCatalogue: async (source, destination) => { assert.equal(source, 'group'); assert.equal(destination, 'other'); calls++; return { suppliers: 1, products: 2, skipped: 0 }; } },
    });
    return View({ organisations: [{ id: 'group', name: 'Good Chem', role: 'Group Admin' }, { id: 'other', name: 'World Famous Dive Bars', role: 'Group Admin' }], canCreate: false, activeId: 'other', initialName: '', ownerNeedsVerification: false, memberId: 'admin', memberEmail: 'admin@example.test' });
  }
  try {
    await nodes(render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(calls, 0); assert.match(confirmation, /from Good Chem to World Famous Dive Bars/);
    confirmed = true;
    await nodes(render()).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(calls, 1);
  } finally { global.window = previousWindow; }
});

test('whole orders and additive locations preserve fractions, old sheets and per-pub templates', () => withFixture(async f => {
  const { suggestedOrderQuantity } = f.load('@/lib/cellar-data');
  const { freshCountLocations, addCountLocation, setCountLocationQuantity, validCountLocations } = f.load('@/lib/cellar-count-locations');
  for (const category of ['Draught', 'Spirits', 'Wine', 'Soft Drinks', 'Food', 'Consumables', 'Bottled Beer']) {
    for (const [onHand, par, expected] of [[1.4, 4.4, 3], [1.25, 3, 2], [1, 3, 2], [3, 3, 0], [4, 3, 0], [.75, 1, 1]]) {
      assert.equal(suggestedOrderQuantity({ category }, onHand, par), expected);
    }
  }
  const old = { id: 'count', siteId: 'pub', status: 'In progress', quantities: { wine: 1.25 }, expected: { wine: 2 } };
  let count = addCountLocation(old, 'Bar', 'bar');
  assert.equal(count.locations[0].name, 'Previously counted');
  assert.equal(count.quantities.wine, 1.25);
  count = setCountLocationQuantity(count, 'bar', 'wine', .5);
  assert.equal(count.quantities.wine, 1.75);
  count = setCountLocationQuantity(count, 'bar', 'wine', .75);
  assert.equal(count.quantities.wine, 2, 'editing replaces this area, not cumulative double-add');
  assert.equal(old.quantities.wine, 1.25, 'legacy data not mutated');
  assert.equal(validCountLocations(count), true);
  assert.equal(validCountLocations({ ...count, quantities: { wine: 9 } }), false);
  assert.equal(validCountLocations({ ...old }, count), false, 'older clients cannot erase location breakdowns');
  assert.equal(addCountLocation(count, ' bar ', 'again'), null);
  assert.equal(addCountLocation({ ...count, status: 'Complete' }, 'Store', 'store'), null);
  for (const qty of [-1, NaN, Infinity]) assert.equal(setCountLocationQuantity(count, 'bar', 'wine', qty), count);
  assert.equal(setCountLocationQuantity(count, 'bar', 'foreign', 4), count);
  assert.equal(setCountLocationQuantity({ ...count, status: 'Complete' }, 'bar', 'wine', 4).quantities.wine, 2);
  assert.deepEqual(freshCountLocations().map(a => a.name), ['Cellar', 'Bar']);
  assert.ok(freshCountLocations(count).every(a => !Object.keys(a.quantities).length), 'new sheets reuse only names, never quantities');
  const invalid = structuredClone(count); invalid.locations[0].quantities.foreign = 1;
  assert.equal(validCountLocations(invalid), false);
}));

test('location counts persist and reconcile only their pub and organisation, invalid totals are refused', () => withFixture(async f => {
  f.as('admin');
  const payload = f.workspace.emptyCellarPayload();
  payload.data.sites = [{ id: 'pub', name: 'Pub' }, { id: 'privatePub', name: 'Other pub' }];
  payload.data.suppliers = [{ id: 'supplier', name: 'Supplier', sites: ['pub'], categories: ['Wine'] }];
  payload.data.products = [{ id: 'wine', name: 'Wine', category: 'Wine', supplierId: 'supplier', pack: '750ml', unit: 'bottle', cost: 5, par: 3, stock: { pub: 10, privatePub: 17 }, opening: {} }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  const { freshCountLocations, setCountLocationQuantity } = f.load('@/lib/cellar-count-locations');
  let count = { id: 'count', date: '2026-11-15', siteId: 'pub', type: 'Full', status: 'In progress', takenBy: 'Admin', quantities: { wine: 0 }, expected: { wine: 10 }, locations: freshCountLocations() };
  count = setCountLocationQuantity(count, 'area-0', 'wine', 1.25);
  count = setCountLocationQuantity(count, 'area-1', 'wine', .5);
  const original = await f.actions.getCellarSnapshot('group');
  const next = { ...original, data: { ...original.data, counts: [count] } };
  await f.actions.saveCellarSnapshot(next, original.revision, 'group');
  let saved = await f.actions.getCellarSnapshot('group');
  assert.deepEqual(saved.data.counts[0], count);
  assert.equal(saved.data.products[0].stock.pub, 10, 'draft counts do not post to stock');
  const bad = structuredClone(saved); bad.data.counts[0].quantities.wine = 42;
  await assert.rejects(f.actions.saveCellarSnapshot(bad, saved.revision, 'group'), /matching pub totals/);
  const foreign = structuredClone(saved); foreign.data.counts[0].locations[0].quantities.foreign = 1;
  await assert.rejects(f.actions.saveCellarSnapshot(foreign, saved.revision, 'group'), /matching pub totals/);
  const completed = structuredClone(saved);
  completed.data.counts[0] = reviewedTestCount(f, completed.data.counts[0]);
  completed.data.counts[0].status = 'Complete';
  completed.data.products[0].stock.pub = 1.75;
  await f.actions.saveCellarSnapshot(completed, saved.revision, 'group');
  saved = await f.actions.getCellarSnapshot('group');
  assert.equal(saved.data.products[0].stock.pub, 1.75);
  assert.equal(saved.data.products[0].stock.privatePub, 17);
  assert.deepEqual(saved.data.counts[0].locations, count.locations);
  f.as('otherAdmin');
  assert.equal((await f.actions.getCellarSnapshot('other')).data.counts.length, 0);
  await assert.rejects(f.actions.saveCellarSnapshot(saved, saved.revision, 'group'), /access/);
}));

test('stocktake UI edits a location, shows combined totals and exports whole orders', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  const locations = f.load('@/lib/cellar-count-locations');
  const product = { id: 'wine', name: 'Wine', category: 'Wine', supplierId: 'supplier', pack: '750ml', unit: 'bottle', cost: 5, par: 3, stock: { pub: 1.75 }, opening: {} };
  let count = { id: 'count', date: '2026-11-15', siteId: 'pub', type: 'Full', status: 'In progress', takenBy: 'Admin', quantities: { wine: 0 }, expected: { wine: 2 }, locations: locations.freshCountLocations() };
  count = locations.setCountLocationQuantity(count, 'area-0', 'wine', 1.25);
  count = locations.setCountLocationQuantity(count, 'area-1', 'wine', .5);
  const Group = Symbol('SizeGroup');
  let updated, csv, stateIndex = 0, choice = { countId: 'count', id: 'area-1' };
  const View = component('StockTakeView', {
    '@/lib/cellar-count-range': f.load('@/lib/cellar-count-range'),
    '@/lib/cellar-count-progress': f.load('@/lib/cellar-count-progress'),
    react: { useEffect: () => {}, useState: initial => [stateIndex++ === 1 ? choice : initial, () => {}], useMemo: fn => fn() },
    '@/lib/cellar-data': lib,
    '@/lib/cellar-count-locations': locations,
    '@/lib/cellar-unlisted-count': f.load('@/lib/cellar-unlisted-count'),
    '@/lib/cellar-count-sections': f.load('@/lib/cellar-count-sections'),
    '@/lib/cellar-product-sizes': f.load('@/lib/cellar-product-sizes'),
    '@/lib/cellar-draught-types': f.load('@/lib/cellar-draught-types'),
    '@/lib/cellar-draught-count': f.load('@/lib/cellar-draught-count'),
    '@/components/cellar-book/StockCountSizeGroup': { __esModule: true, default: Group },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, money: String, downloadCsv: (...args) => { csv = args; } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [{ id: 'pub', name: 'Pub' }], suppliers: [{ id: 'supplier', name: 'Supplier' }], products: [product], counts: [count] }, siteId: 'pub', allowedSiteIds: ['pub'], canDo: () => true, role: 'Group Admin', updateCount: c => { updated = c; } }) },
  });
  count.progress = Object.fromEntries(count.locations.map(area => [area.id, Object.keys(count.quantities)]));
  const tree = View();
  const row = nodes(tree).find(n => n.type === Group).props.children(product);
  const input = nodes(row).find(n => n.props?.['aria-label']?.startsWith('Counted quantity'));
  assert.equal(input.props.value, .5, 'input shows Bar, not whole-pub stock');
  input.props.onChange({ target: { value: '.75' } });
  assert.equal(updated.quantities.wine, 2);
  assert.equal(updated.locations[0].quantities.wine, 1.25);
  const text = JSON.stringify(row);
  assert.match(text, /Pub total/); assert.match(text, /1.75/);
  nodes(tree).find(n => [n.props?.children].flat().some(c => typeof c === 'string' && c.trim() === 'Export order list')).props.onClick();
  assert.equal(csv[1][1][5], 2, 'CSV rounds 1.25 shortfall up to two bottles');
  nodes(tree).find(n => [n.props?.children].flat().some(c => typeof c === 'string' && c.trim() === 'Export CSV')).props.onClick();
  assert.deepEqual(csv[1][0].slice(-2), ['Cellar', 'Bar']);
  assert.deepEqual(csv[1][1].slice(-2), [1.25, .5]);
  stateIndex = 0; choice = { countId: 'count', id: 'total' };
  const totalRow = nodes(View()).find(n => n.type === Group).props.children(product);
  assert.equal(nodes(totalRow).some(n => n.props?.['aria-label']?.startsWith('Counted quantity')), false, 'summed totals are read-only');
}));

test('stock count PDFs retain location breakdowns and blank location spaces without changing data', () => withFixture(async f => {
  const { createStockCountPdf } = f.load('@/lib/cellar-count-pdf');
  const product = { id: 'wine', name: 'Wine', category: 'Wine', supplierId: 'supplier', pack: '750ml', unit: 'bottle' };
  const count = { quantities: { wine: 1.75 }, expected: { wine: 2 }, date: '2026-11-15', type: 'Full', status: 'Complete', takenBy: 'Admin', locations: [{ id: 'cellar', name: 'Cellar', quantities: { wine: 1.25 } }, { id: 'bar', name: 'Bar', quantities: { wine: .5 } }] };
  const before = structuredClone(count);
  const options = { count, products: [product], suppliers: [{ id: 'supplier', name: 'Supplier' }], siteName: 'Pub' };
  const report = createStockCountPdf({ ...options, blank: false }).output();
  assert.match(report, /Cellar: 1.25/); assert.match(report, /Bar: 0.5/);
  const blank = createStockCountPdf({ ...options, blank: true }).output();
  assert.match(blank, /Cellar: ________/); assert.match(blank, /Bar: ________/);
  assert.deepEqual(count, before);
}));

test('unlisted stock can be saved by stock takers, requires admin setup, and posts only on completion', () => withFixture(async f => {
  f.as('admin');
  const base = await f.actions.getCellarSnapshot('group');
  base.data.suppliers = [{ id: 'supplier', name: 'Supplier', sites: ['pub'], categories: ['Wine'] }];
  base.data.products = [];
  await f.actions.saveCellarSnapshot(base, base.revision, 'group');
  await f.db.insert(f.schema.cellarMembership).values({ id: 'counter', groupId: 'group', userId: 'staff', role: 'Stock Taker', siteIds: ['pub'] });
  f.as('staff');
  let snapshot = await f.actions.getCellarSnapshot('group');
  const item = { id: 'missing', name: 'Found wine', pack: '750ml bottle', unit: 'bottle', category: 'Wine', quantities: { 'area-0': 2, 'area-1': .5 } };
  const count = { id: 'found', date: '2026-11-15', siteId: 'pub', status: 'In progress', type: 'Full', takenBy: 'Staff', quantities: {}, expected: {}, locations: f.load('@/lib/cellar-count-locations').freshCountLocations(), unlistedItems: [item] };
  snapshot.data.counts = [count];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.counts[0].unlistedItems[0].name, 'Found wine');
  const incomplete = structuredClone(snapshot); incomplete.data.counts[0].status = 'Complete';
  await assert.rejects(f.actions.saveCellarSnapshot(incomplete, snapshot.revision, 'group'), /Unlisted products/);
  const product = { id: 'real-wine', name: 'Found wine', pack: '750ml each', unit: 'bottle', category: 'Wine', supplierId: 'supplier', cost: 7, par: 4, stock: { pub: 0 }, opening: { pub: 0 }, containerMl: 750 };
  const lib = f.load('@/lib/cellar-unlisted-count');
  const resolved = lib.resolveUnlistedItem(count, item.id, product);
  assert.equal(resolved.quantities[product.id], 2.5);
  const forged = structuredClone(snapshot); forged.data.counts = [resolved]; forged.data.products = [product];
  await assert.rejects(f.actions.saveCellarSnapshot(forged, snapshot.revision, 'group'));
  f.as('admin'); snapshot = await f.actions.getCellarSnapshot('group');
  const invalid = structuredClone(snapshot); invalid.data.products = [product]; invalid.data.counts = [structuredClone(resolved)]; invalid.data.counts[0].quantities[product.id] = 999;
  await assert.rejects(f.actions.saveCellarSnapshot(invalid, snapshot.revision, 'group'), /Unlisted products|matching pub totals/);
  const wrongSupplier = structuredClone(snapshot); wrongSupplier.data.products = [{ ...product, supplierId: 'foreign' }]; wrongSupplier.data.counts = [resolved];
  await assert.rejects(f.actions.saveCellarSnapshot(wrongSupplier, snapshot.revision, 'group'), /supplier assigned/);
  snapshot.data.products = [product]; snapshot.data.counts = [resolved];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].stock.pub, 0, 'catalogue registration is not a stock posting');
  assert.equal(lib.pendingCountItems(snapshot.data.counts[0]).length, 0);
  assert.equal(lib.resolveUnlistedItem(snapshot.data.counts[0], item.id, product), null, 'cannot double attach');
  snapshot.data.counts[0] = reviewedTestCount(f, snapshot.data.counts[0]);
  snapshot.data.counts[0].status = 'Complete'; snapshot.data.products[0].stock.pub = 2.5;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  assert.equal((await f.actions.getCellarSnapshot('group')).data.products[0].stock.pub, 2.5);
  f.as('otherAdmin'); assert.equal((await f.actions.getCellarSnapshot('other')).data.counts.length, 0);
}));

test('unlisted units, legacy areas and invalid entries remain safe', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-unlisted-count');
  const item = { id: 'missing', name: 'Found', pack: '750ml', category: 'Wine', unit: 'bottle', quantities: { total: 2.5 } };
  const count = { id: 'count', siteId: 'pub', status: 'In progress', quantities: {}, expected: {}, unlistedItems: [item] };
  const product = { id: 'real', unit: 'bottle', category: 'Wine', supplierId: 'supplier', cost: 5, stock: {} };
  assert.equal(lib.validUnlistedItems(count, undefined, false, []), true);
  for (const qty of [-1, Infinity, NaN]) assert.equal(lib.validUnlistedItems({ ...count, unlistedItems: [{ ...item, quantities: { total: qty } }] }, undefined, true, []), false);
  assert.equal(lib.validUnlistedItems({ ...count, unlistedItems: [{ ...item, quantities: { foreign: 1 } }] }, undefined, true, []), false);
  assert.equal(lib.validUnlistedItems({ ...count, unlistedItems: [item, item] }, undefined, true, []), false);
  assert.equal(lib.resolveUnlistedItem(count, item.id, { ...product, unit: 'case' }), null);
  assert.equal(lib.resolveUnlistedItem(count, item.id, { ...product, cost: NaN }), null);
  const converted = f.load('@/lib/cellar-count-locations').addCountLocation(count, 'Bar', 'bar');
  assert.deepEqual(converted.unlistedItems[0].quantities, { previous: 2.5 });
  assert.equal(lib.validUnlistedItems(converted, count, true, []), true);
  const resolved = lib.resolveUnlistedItem(converted, item.id, product);
  assert.equal(resolved.locations[0].quantities.real, 2.5);
  assert.equal(resolved.locations[1].quantities.real, 0);
}));

test('unlisted input UI saves a named item and edits independent location quantities', () => {
  let state = { name: 'Found wine', pack: '750ml bottle', category: 'Wine', unit: 'bottle' }, updated;
  const count = { id: 'count', status: 'In progress', locations: [{ id: 'cellar', name: 'Cellar' }, { id: 'bar', name: 'Bar' }], quantities: {}, expected: {} };
  const View = component('UnlistedCountItems', {
    react: { useState: () => [state, () => {}] },
    '@/lib/cellar-data': { stockCategories: ['Wine'] },
    '@/lib/cellar-unlisted-count': { pendingCountItems: c => (c.unlistedItems ?? []).filter(i => !i.productId), unlistedItemTotal: i => Object.values(i.quantities).reduce((a, b) => a + b, 0) },
  });
  const tree = View({ count, onChange: c => { updated = c; } });
  nodes(tree).find(n => n.props?.children === 'Add unlisted product').props.onClick();
  assert.equal(updated.unlistedItems[0].name, 'Found wine'); assert.deepEqual(updated.unlistedItems[0].quantities, {});
  const next = View({ count: updated, onChange: c => { updated = c; } });
  nodes(next).find(n => n.props?.['aria-label'] === 'Found wine at Bar').props.onChange({ target: { value: '1.5' } });
  assert.equal(updated.unlistedItems[0].quantities.bar, 1.5);
  assert.equal(updated.unlistedItems[0].quantities.cellar, undefined);
});

test('Products flags unlisted items and requires an explicit price before admin registration', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  const unlisted = f.load('@/lib/cellar-unlisted-count');
  const states = []; let index = 0, resolved;
  const count = { id: 'count', siteId: 'pub', date: '2026-11-15', status: 'In progress', unlistedItems: [{ id: 'item', name: 'Found wine', pack: '750ml bottle', category: 'Wine', unit: 'bottle', quantities: { cellar: 2 } }] };
  const View = component('ProductsView', {
    '@/lib/cellar-spirit-types': f.load('@/lib/cellar-spirit-types'),
    sonner: { toast: { error: () => {}, success: () => {} } },
    react: { useState: initial => { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; }, useMemo: fn => fn() },
    '@/lib/cellar-data': lib,
    '@/lib/cellar-unlisted-count': unlisted,
    '@/lib/cellar-draught-types': f.load('@/lib/cellar-draught-types'),
    '@/lib/cellar-product-sizes': f.load('@/lib/cellar-product-sizes'),
    '@/lib/cellar-utils': { formatQuantity: String, money: String, siteName: () => 'Pub', supplierName: () => 'Supplier' },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { counts: [count], products: [], suppliers: [{ id: 'supplier', name: 'Supplier', sites: ['pub'] }], sites: [{ id: 'pub', name: 'Pub' }] }, siteId: 'pub', role: 'Group Admin', canDo: () => true, allowedSiteIds: ['pub'], addProduct: product => { resolved = ['new', 'new', product]; return true; }, resolveCountItem: (...args) => { resolved = args; return true; } }) },
  });
  const render = () => { index = 0; return View(); };
  let tree = render();
  assert.ok(nodes(tree).some(n => n.props?.['aria-label'] === 'Products needing setup'));
  nodes(tree).find(n => n.props?.children === 'Set up product').props.onClick();
  tree = render();
  const formIndex = states.findIndex(s => s && typeof s === 'object' && 'sitePars' in s);
  assert.equal(states[formIndex].name, 'Found wine'); assert.equal(states[formIndex].cost, '');
  const save = () => nodes(tree).find(n => [n.props?.children].flat().some(c => c === 'Save product')).props.onClick();
  save(); assert.equal(resolved, undefined, 'blank cost is not silently treated as zero');
  states[formIndex] = { ...states[formIndex], cost: '7.50' }; tree = render(); save();
  assert.equal(resolved[0], 'count'); assert.equal(resolved[1], 'item');
  assert.equal(resolved[2].supplierId, 'supplier'); assert.equal(resolved[2].cost, 7.5);
  assert.equal(resolved[2].unit, 'bottle'); assert.equal(resolved[2].stock.pub, 0);
  states[formIndex] = { ...states[formIndex], category: 'Draught', unit: 'keg', pack: '30L keg' };
  tree = render();
  const pack = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(child => child.props?.id === 'product-pack'));
  assert.ok(nodes(pack).some(n => n.props?.value === '20L keg'), '20L is a preset option, not custom text');
  pack.props.onValueChange('20L keg'); tree = render(); save();
  assert.equal(resolved[2].pack, '20L keg'); assert.equal(resolved[2].unit, 'keg');
}));

test('100ml deal makes two cocktails: portion, ingredient cost and explicit overrides', () => withFixture(async f => {
  const { premixMlPerCocktail, cocktailsPerMeasure, cocktailIngredientCost } = f.load('@/lib/cellar-cocktail-portions');
  const products = [{ id: 'spirit', category: 'Spirits', unit: 'bottle', containerMl: 1000, cost: 20 }, { id: 'juice', category: 'Soft Drinks', unit: 'litre', cost: 2 }];
  const recipe = { measureMl: 100, premixIngredients: [{ productId: 'spirit', quantityMl: 1000 }], servingIngredients: [{ productId: 'juice', quantityMl: 100 }] };
  assert.equal(cocktailsPerMeasure(recipe), 2);
  assert.equal(premixMlPerCocktail(recipe), 50);
  assert.equal(cocktailIngredientCost(recipe, products), 1.2, '50ml premix £1 plus 100ml per-cocktail mixer £0.20');
  assert.equal(premixMlPerCocktail({ measureMl: 50 }), 50, 'existing single 50ml cocktails remain unchanged');
  assert.equal(premixMlPerCocktail({ measureMl: 100, cocktailsPerMeasure: 1 }), 100, 'explicit old-style single pour retained');
  assert.equal(premixMlPerCocktail({ measureMl: 150, cocktailsPerMeasure: 3 }), 50);
  const before = structuredClone(recipe); cocktailIngredientCost(recipe, products); assert.deepEqual(recipe, before);
}));

test('ledger only lists products relevant to the selected site and retains real history', () => withFixture(async f => {
  const { productsForLedger } = f.load('@/lib/cellar-ledger-products');
  const product = (id, supplierId, stock = {}, opening = {}) => ({ id, supplierId, stock, opening });
  const data = {
    suppliers: [{ id: 'a', sites: ['pub-a'] }, { id: 'b', sites: ['pub-b'] }],
    products: [product('a-only', 'a'), product('b-only', 'b', { 'pub-b': 9 }), product('remaining', 'b', { 'pub-a': 2 }), product('history', 'b'), product('invoice-only', 'b'), { ...product('recipe', 'a'), recipeId: 'mix' }],
    documents: [{ siteId: 'pub-a', type: 'Delivery note', status: 'Approved', lines: [{ productId: 'history' }] }, { siteId: 'pub-a', type: 'Invoice', status: 'Approved', lines: [{ productId: 'invoice-only' }] }], counts: [], transfers: [],
  };
  assert.deepEqual(productsForLedger(data, ['pub-a']).map(p => p.id), ['a-only', 'remaining', 'history']);
  assert.deepEqual(productsForLedger(data, []).map(p => p.id), [], 'invalid/inaccessible site cannot fall back to a different pub');
  assert.ok(productsForLedger(data, ['pub-b']).some(p => p.id === 'b-only'));
  assert.equal(productsForLedger(data, ['pub-b']).some(p => p.id === 'a-only'), false);
}));

test('ledger UI, summary and CSV follow selected-site changes; controls share aligned grid', () => withFixture(async f => {
  let currentSite = 'a', csv;
  const data = { sites: [{ id: 'a', name: 'Pub A' }, { id: 'b', name: 'Pub B' }], suppliers: [{ id: 'sa', name: 'Supplier A', sites: ['a'] }, { id: 'sb', name: 'Supplier B', sites: ['b'] }],
    products: [{ id: 'pa', name: 'Alpha', supplierId: 'sa', stock: { a: 2 }, opening: { a: 3 }, category: 'Wine', unit: 'bottle', pack: '750ml', cost: 5, par: 4 }, { id: 'pb', name: 'Beta', supplierId: 'sb', stock: { b: 20 }, opening: { b: 25 }, category: 'Wine', unit: 'bottle', pack: '750ml', cost: 8, par: 30 }], documents: [], counts: [], transfers: [] };
  const View = component('StockLedgerView', {
    '@/lib/cellar-ledger-tools': f.load('@/lib/cellar-ledger-tools'),
    '@/lib/cellar-transfer-units': f.load('@/lib/cellar-transfer-units'),
    react: { useState: initial => [initial, () => {}], useEffect: () => {} },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-ledger-products': f.load('@/lib/cellar-ledger-products'),
    '@/lib/cellar-draught-types': f.load('@/lib/cellar-draught-types'),
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, money: n => `£${n}`, supplierName: id => id, downloadCsv: (...args) => { csv = args; } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, siteId: currentSite, allowedSiteIds: ['a', 'b'], canDo: () => true }) },
  });
  let tree = View(); let text = JSON.stringify(tree);
  assert.match(text, /Alpha/); assert.doesNotMatch(text, /Beta/); assert.match(text, /£10/); assert.doesNotMatch(text, /£160/);
  nodes(tree).find(n => [n.props?.children].flat().some(c => typeof c === 'string' && c.trim() === 'Export CSV')).props.onClick();
  assert.equal(csv[1].length, 2); assert.equal(csv[1][1][0], 'Alpha'); assert.equal(csv[1][1][8], 2);
  const input = nodes(tree).find(n => n.props?.['aria-label'] === 'Search products');
  const trigger = nodes(tree).find(n => n.props?.['aria-label'] === 'Filter by category');
  assert.match(input.props.className, /h-9/); assert.match(trigger.props.className, /data-\[size=default\]:h-9/);
  assert.ok(nodes(tree).some(n => n.props?.className?.includes('grid-cols-[minmax(0,1fr)_135px]')));
  currentSite = 'b'; tree = View(); text = JSON.stringify(tree);
  assert.match(text, /Beta/); assert.doesNotMatch(text, /Alpha/); assert.match(text, /£160/);
}));

test('recipe card displays 50ml and cost per cocktail for the two-cocktail 100ml deal', () => withFixture(async f => {
  const recipe = { id: 'mix', name: 'Deal mix', measureMl: 100, premixIngredients: [{ productId: 'spirit', quantityMl: 1000 }], servingIngredients: [{ productId: 'juice', quantityMl: 100 }], premixStockMlBySite: { pub: 500 }, batches: [], serves: [] };
  const View = component('CocktailRecipesView', {
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-cocktail-portions': f.load('@/lib/cellar-cocktail-portions'),
    '@/lib/cellar-utils': { formatQuantity: String, money: n => `£${n}`, siteName: () => 'Pub' },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [{ id: 'pub', name: 'Pub' }], products: [{ id: 'spirit', category: 'Spirits', unit: 'bottle', containerMl: 1000, cost: 20 }, { id: 'juice', category: 'Soft Drinks', unit: 'litre', cost: 2 }], cocktailRecipes: [recipe] }, role: 'Group Admin', siteId: 'pub', allowedSiteIds: ['pub'], ready: true, canDo: () => true }) },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => [] },
  });
  const tree = View(); const text = JSON.stringify(tree);
  assert.match(text, /£1.2/); assert.match(text, /ml premix per cocktail/); assert.match(text, /Cocktails ready/);
  assert.equal(nodes(tree).find(n => n.props?.id === 'recipe-measure').props.value, '100');
  assert.equal(nodes(tree).find(n => n.props?.id === 'recipe-cocktails-per-pour').props.value, '2');
}));

test('serving two individual cocktails deducts 100ml premix and two per-cocktail mixers only at selected pub', () => withFixture(async f => {
  const recipe = { id: 'mix', name: 'Mix', measureMl: 100, premixYieldMl: 1000, premixIngredients: [{ productId: 'spirit', quantityMl: 1000 }], servingIngredients: [{ productId: 'juice', quantityMl: 100 }], premixStockMlBySite: { pub: 500, other: 800 }, batches: [], serves: [] };
  const data = f.workspace.emptyCellarPayload().data;
  data.sites = [{ id: 'pub' }, { id: 'other' }];
  data.cocktailRecipes = [recipe];
  data.products = [{ id: 'juice', name: 'Juice', category: 'Soft Drinks', unit: 'litre', cost: 2, stock: { pub: 2, other: 3 }, opening: {} }];
  const snapshot = { data, operations: {}, reviewDrafts: [], role: 'Group Admin', allowedSiteIds: ['pub'], rolePermissionOverrides: {}, memberName: 'Admin', revision: 1, groupId: 'group' };
  let state = data;
  const Provider = component('CellarBookProvider', {
    react: { createContext: () => ({ Provider: 'Provider' }), useState: initial => [initial, next => { if (typeof next === 'function') state = next(state); }], useMemo: fn => fn(), useRef: current => ({ current }), useCallback: fn => fn, useEffect: () => {} },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-cocktail-portions': f.load('@/lib/cellar-cocktail-portions'),
  });
  const api = Provider({ snapshot, children: null }).props.value;
  assert.equal(api.recordCocktailServings('mix', 'other', 2), false);
  assert.equal(api.recordCocktailServings('mix', 'pub', 2), true);
  assert.equal(state.cocktailRecipes[0].premixStockMlBySite.pub, 400);
  assert.equal(state.cocktailRecipes[0].premixStockMlBySite.other, 800);
  assert.equal(state.products[0].stock.pub, 1.8);
  assert.equal(state.products[0].stock.other, 3);
  assert.equal(state.cocktailRecipes[0].serves[0].servings, 2);
  assert.equal(recipe.premixStockMlBySite.pub, 500, 'source recipe/historical state is not mutated');
}));

test('copied suppliers remain visible to admins before pub assignment and survive ordinary saves', () => withFixture(async f => {
  await catalogueFixture(f); f.as('admin');
  await f.actions.copyCellarCatalogue('group', 'other');
  let snapshot = await f.actions.getCellarSnapshot('other');
  assert.equal(snapshot.data.suppliers.length, 1, 'unassigned supplier must not be filtered out of admin snapshot');
  const [supplier] = snapshot.data.suppliers;
  assert.equal(supplier.name, 'Test supplier'); assert.deepEqual(supplier.sites, []);
  assert.equal(snapshot.data.products[0].supplierId, supplier.id);
  const productBefore = structuredClone(snapshot.data.products[0]);
  snapshot.data.threshold += 1;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'other');
  snapshot = await f.actions.getCellarSnapshot('other');
  assert.equal(snapshot.data.suppliers[0].id, supplier.id);
  assert.deepEqual(snapshot.data.products[0], productBefore);
  const staleClient = structuredClone(snapshot); staleClient.data.suppliers = [];
  await f.actions.saveCellarSnapshot(staleClient, snapshot.revision, 'other');
  snapshot = await f.actions.getCellarSnapshot('other');
  assert.equal(snapshot.data.suppliers[0].id, supplier.id, 'older tab cannot delete a supplier referenced by products');
  await f.db.insert(f.schema.cellarMembership).values({ id: 'otherStaff', groupId: 'other', userId: 'staff', role: 'Stock Taker', siteIds: ['dive-pub'] });
  f.as('staff');
  assert.equal((await f.actions.getCellarSnapshot('other')).data.suppliers.length, 0, 'unassigned supplier is admin-only until assigned');
  f.as('admin'); snapshot = await f.actions.getCellarSnapshot('other');
  snapshot.data.suppliers[0].sites = ['dive-pub'];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'other');
  f.as('staff'); const staff = await f.actions.getCellarSnapshot('other');
  assert.equal(staff.data.suppliers[0].id, supplier.id);
  assert.equal(staff.data.products[0].supplierId, supplier.id);
}));

test('supplier UI offers pub assignment for copied unassigned accounts instead of empty state', () => {
  const supplier = { id: 'copied', name: 'Copied brewer', categories: ['Draught'], sites: [], accountNumber: '', spend: 0, lastDelivery: '' };
  const View = component('SuppliersView', {
    '@/lib/cellar-data': { stockCategories: ['Draught'] },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, money: String },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [{ id: 'pub', name: 'Pub' }], suppliers: [supplier], products: [], documents: [] }, role: 'Group Admin', siteId: 'group', allowedSiteIds: ['pub'], canDo: () => true }) },
  });
  const tree = View(); const text = JSON.stringify(tree);
  assert.ok(nodes(tree).some(n => n.props?.['aria-label'] === 'Suppliers needing pub assignment'));
  assert.match(text, /Copied brewer/); assert.match(text, /Assign pubs/); assert.doesNotMatch(text, /No supplier accounts found/);
});

test('Products resolves unassigned copied supplier names and includes the supplier filter for admins', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  const View = component('ProductsView', {
    '@/lib/cellar-spirit-types': f.load('@/lib/cellar-spirit-types'),
    '@/lib/cellar-data': lib,
    '@/lib/cellar-unlisted-count': f.load('@/lib/cellar-unlisted-count'),
    '@/lib/cellar-draught-types': f.load('@/lib/cellar-draught-types'),
    '@/lib/cellar-product-sizes': f.load('@/lib/cellar-product-sizes'),
    '@/lib/cellar-utils': { formatQuantity: String, money: String, siteName: () => 'Pub', supplierName: f.load('@/lib/cellar-utils').supplierName },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { counts: [], documents: [], products: [{ id: 'beer', name: 'Ruin Pils', category: 'Draught', pack: '11 gallon keg', unit: 'keg', supplierId: 'copied', stock: {}, opening: {}, cost: 75, par: 0 }], suppliers: [{ id: 'copied', name: 'Correct brewer', sites: [] }], sites: [{ id: 'pub', name: 'Pub' }] }, role: 'Group Admin', siteId: 'group', canDo: () => true, allowedSiteIds: ['pub'] }) },
  });
  const tree = View(); const text = JSON.stringify(tree);
  assert.match(text, /Correct brewer/); assert.match(text, /Ruin Pils/); assert.doesNotMatch(text, /Unknown supplier/);
  assert.ok(nodes(tree).some(n => n.props?.value === 'copied' && n.props?.children === 'Correct brewer'));
}));

test('individual can transfers use exact case equivalents and preserve historical unit display', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-transfer-units');
  const product = { category: 'Bottled Beer', unit: 'case', pack: '24 × 330ml', bottlesPerCase: 24 };
  assert.equal(lib.individualTransferQuantity(product, 1), 1 / 24);
  assert.equal(lib.individualTransferQuantity(product, 24), 1);
  for (const qty of [0, -1, .5, NaN, Infinity]) assert.equal(lib.individualTransferQuantity(product, qty), null);
  assert.equal(lib.transferCaseSize({ ...product, bottlesPerCase: undefined, pack: '12 x 330ml' }), 12);
  assert.equal(lib.transferCaseSize({ ...product, bottlesPerCase: undefined, pack: 'unknown case' }), null);
  assert.equal(lib.transferCaseSize({ ...product, category: 'Food' }), null, 'do not guess a container size for food cases');
  const row = { quantity: 1 / 24, unit: 'case of 24', itemQuantity: 1, itemsPerCase: 24 };
  assert.equal(lib.validIndividualTransfer(row, product), true);
  assert.equal(lib.validIndividualTransfer({ ...row, quantity: 1 }, product), false);
  assert.deepEqual(lib.transferDisplay(row), { quantity: 1, unit: 'individual cans/bottles' });
  assert.deepEqual(lib.transferDisplay({ quantity: 2, unit: 'case of 24' }), { quantity: 2, unit: 'case of 24' });
}));

test('real transfer provider records internal handovers and refuses the old immediate inter-pub path', () => withFixture(async f => {
  const data = f.workspace.emptyCellarPayload().data;
  data.sites = [{ id: 'pub' }, { id: 'other' }];
  data.products = [{ id: 'beer', name: 'Beer', category: 'Bottled Beer', pack: '24 x 330ml', unit: 'case', bottlesPerCase: 24, stock: { pub: 1, other: 0 }, opening: {} }];
  const snapshot = { data, operations: {}, reviewDrafts: [], role: 'Group Admin', allowedSiteIds: ['pub', 'other'], rolePermissionOverrides: {}, memberName: 'Admin', revision: 1, groupId: 'group' };
  let state = data;
  const Provider = component('CellarBookProvider', {
    react: { createContext: () => ({ Provider: 'Provider' }), useState: initial => [initial, next => { if (typeof next === 'function') state = next(state); }], useMemo: fn => fn(), useRef: current => ({ current }), useCallback: fn => fn, useEffect: () => {} },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-transfer-units': f.load('@/lib/cellar-transfer-units'),
  });
  const api = Provider({ snapshot, children: null }).props.value;
  const input = { fromSiteId: 'pub', toSiteId: 'pub', fromLocation: 'Pub stock', toLocation: 'Hop Pole Kitchen', productId: 'beer', quantity: 1 / 24, itemQuantity: 1, date: '2026-11-15', notes: '' };
  const saved = api.addStockTransfer(input);
  assert.equal(saved.itemQuantity, 1); assert.equal(saved.itemsPerCase, 24); assert.equal(saved.quantity, 1 / 24);
  assert.equal(state.products[0].stock.pub, 1, 'same-pub kitchen handover does not change pub total');
  assert.equal(api.addStockTransfer({ ...input, quantity: 1 }), null, 'one-can metadata cannot transfer a full case');
  const cross = api.addStockTransfer({ ...input, toSiteId: 'other' });
  assert.equal(cross, null, 'inter-pub dispatch must use the server acceptance workflow'); assert.equal(state.products[0].stock.pub, 1); assert.equal(state.products[0].stock.other, 0);
  assert.equal(api.addStockTransfer({ ...input, toSiteId: 'foreign' }), null);
  assert.equal(api.addStockTransfer({ ...input, quantity: 25 / 24, itemQuantity: 25 }).recordOnly, true);
  assert.equal(state.products[0].stock.pub, 1);
}));

test('transfer dialog defaults a case of beer to individual cans and passes one-can stock equivalent', () => withFixture(async f => {
  const states = []; let index = 0, submitted;
  const product = { id: 'beer', name: 'Beer', category: 'Bottled Beer', pack: '24 x 330ml', unit: 'case', bottlesPerCase: 24, stock: { pub: 1 } };
  const Dialog = component('SiteTransferDialog', {
    react: { useState: initial => { const i = index++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; }, useEffect: () => {} },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-transfer-units': f.load('@/lib/cellar-transfer-units'),
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => ({}) },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ groupId: 'group', saveStatus: 'saved', refreshWorkspace: async () => {} }) },
    '@/app/cellar-transfer-actions': { dispatchCellarTransferBatch: async input => { submitted = input.items[0]; return [{ ...input, ...submitted, id: submitted.requestId, unit: 'case of 24', itemsPerCase: 24 }]; } },
    sonner: { toast: { success: () => {}, error: () => {} } },
  });
  const render = () => { index = 0; return Dialog({ sites: [{ id: 'pub', name: 'Pub' }], products: [product], defaultFromSiteId: 'pub', onClose: () => {} }); };
  let tree = render();
  const selectFor = id => nodes(tree).find(n => n.props?.children && nodes(n).some(c => c.props?.id === id) && typeof n.props?.onValueChange === 'function');
  selectFor('transfer-product').props.onValueChange('beer'); tree = render();
  selectFor('transfer-to-location').props.onValueChange('Hop Pole Kitchen'); tree = render();
  let input = nodes(tree).find(n => n.props?.id === 'transfer-quantity');
  assert.equal(input.props.step, '1'); assert.equal(input.props.max, undefined, 'record-only quantity is not capped by stock');
  input.props.onChange({ target: { value: '1' } }); tree = render();
  const button = nodes(tree).find(n => n.props?.children === 'Record handover');
  assert.equal(button.props.disabled, false); button.props.onClick(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(submitted.quantity, 1 / 24); assert.equal(submitted.itemQuantity, 1);
  tree = render(); assert.match(JSON.stringify(tree), /individual cans\/bottles/);
}));

test('server saves one-can handovers and rejects mismatched case conversion', () => withFixture(async f => {
  f.as('admin'); let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.data.products = [{ id: 'beer', name: 'Beer', category: 'Bottled Beer', unit: 'case', pack: '24 x 330ml', bottlesPerCase: 24, stock: { pub: 1 }, opening: {}, supplierId: 'supplier', cost: 24, par: 1 }];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  const transfer = { id: 'one-can', date: '2026-11-15', fromSiteId: 'pub', toSiteId: 'pub', fromLocation: 'Pub stock', toLocation: 'Kitchen', productId: 'beer', quantity: 1 / 24, unit: 'case of 24', itemQuantity: 1, itemsPerCase: 24, transferredBy: 'Admin', notes: '' };
  const bad = structuredClone(snapshot); bad.data.transfers = [{ ...transfer, quantity: 1 }];
  await assert.rejects(f.actions.saveCellarSnapshot(bad, snapshot.revision, 'group'), /matching case size/);
  snapshot.data.transfers = [transfer];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.transfers[0].itemQuantity, 1); assert.equal(snapshot.data.products[0].stock.pub, 1);
  snapshot.data.products[0].bottlesPerCase = 12;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.transfers[0].itemsPerCase, 24, 'historical pack conversion must remain unchanged');
}));

// The clock uses device-local time and updates without reloading the dashboard.
test('dashboard greeting follows local hours, date rollover and daylight saving', () => {
  const previousTZ = process.env.TZ;
  process.env.TZ = 'Europe/London';
  let now = null;
  const Greeting = component('DashboardGreeting', { react: { useState: () => [now, () => {}], useEffect: () => {} } });
  const text = tree => tree == null ? '' : typeof tree === 'string' ? tree : [tree.props?.children].flat(Infinity).map(text).join('');
  try {
    const initial = Greeting({ name: 'Alex' });
    assert.match(text(initial), /Welcome, Alex/);
    assert.equal(nodes(initial).some(node => node.type === 'time'), false, 'SSR must not show a stale or server-zone clock');
    for (const [instant, greeting, date, time] of [
      ['2026-11-15T00:00:00Z', 'Good morning', 'Sunday, 15 November 2026', '00:00:00'],
      ['2026-11-15T11:59:59Z', 'Good morning', 'Sunday, 15 November 2026', '11:59:59'],
      ['2026-11-15T12:00:00Z', 'Good afternoon', 'Sunday, 15 November 2026', '12:00:00'],
      ['2026-11-15T18:00:00Z', 'Good evening', 'Sunday, 15 November 2026', '18:00:00'],
      ['2026-11-15T23:59:59Z', 'Good evening', 'Sunday, 15 November 2026', '23:59:59'],
      ['2026-11-16T00:00:00Z', 'Good morning', 'Monday, 16 November 2026', '00:00:00'],
      ['2026-07-15T11:00:00Z', 'Good afternoon', 'Wednesday, 15 July 2026', '12:00:00'],
      ['2026-03-29T01:00:00Z', 'Good morning', 'Sunday, 29 March 2026', '02:00:00'],
    ]) {
      now = new Date(instant);
      const tree = Greeting({ name: 'Alex' });
      assert.ok(text(tree).includes(`${greeting}, Alex.`));
      const clock = nodes(tree).find(node => node.type === 'time');
      assert.equal(clock.props.dateTime, now.toISOString());
      assert.ok(text(clock).includes(date));
      assert.ok(text(clock).includes(time));
    }
    process.env.TZ = 'America/New_York';
    now = new Date('2026-11-15T12:00:00Z');
    assert.match(text(Greeting({ name: 'Alex' })), /Good morning, Alex/, 'must not force UK/server time on visitors');
  } finally {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
  }
});

test('dashboard clock ticks, refreshes on focus/visibility and cleans up', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.parse('2026-11-15T11:59:59Z') });
  const previousWindow = global.window;
  const previousDocument = global.document;
  const win = new EventTarget();
  Object.assign(win, { setTimeout, setInterval, clearTimeout, clearInterval });
  global.window = win;
  global.document = new EventTarget();
  let now = null;
  let cleanup;
  let updates = 0;
  const Greeting = component('DashboardGreeting', { react: {
    useState: () => [now, value => { now = value; updates++; }],
    useEffect: fn => { cleanup = fn(); },
  } });
  try {
    Greeting({ name: 'Alex' });
    assert.equal(now, null);
    t.mock.timers.tick(0);
    assert.equal(now.toISOString(), '2026-11-15T11:59:59.000Z');
    t.mock.timers.tick(1000);
    assert.equal(now.toISOString(), '2026-11-15T12:00:00.000Z');
    t.mock.timers.setTime(Date.parse('2026-11-16T00:00:00Z'));
    win.dispatchEvent(new Event('focus'));
    assert.equal(now.toISOString(), '2026-11-16T00:00:00.000Z');
    t.mock.timers.setTime(Date.parse('2026-11-16T00:01:00Z'));
    document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(now.toISOString(), '2026-11-16T00:01:00.000Z');
    cleanup();
    const before = updates;
    t.mock.timers.tick(2000);
    win.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(updates, before, 'unmount must remove timers and event listeners');
  } finally {
    cleanup?.();
    global.window = previousWindow;
    global.document = previousDocument;
  }
});

test('only configured owner can grant existing admins global access; directory is explicit and audited', () => withFixture(f => withOwner('admin', async () => {
  f.as('otherAdmin');
  await assert.rejects(f.actions.setGlobalAdminAccess('otherAdmin', true), /Only the configured platform owner/);
  f.as('staff');
  await assert.rejects(f.actions.setGlobalAdminAccess('staff', true), /Only the configured platform owner/);
  f.as('admin');
  await assert.rejects(f.actions.setGlobalAdminAccess('staff', true), /existing Group Admin/);
  await assert.rejects(f.actions.setGlobalAdminAccess('unknown', true), /no longer exists/);
  await assert.rejects(f.actions.setGlobalAdminAccess('otherAdmin', 'true'), /valid Group Admin/);
  assert.equal((await f.workspace.getCellarMemberships('otherAdmin')).length, 1);
  const before = await f.db.select().from(f.schema.cellarMembership);
  const candidates = await f.actions.setGlobalAdminAccess('otherAdmin', true);
  assert.equal(candidates.find(account => account.id === 'otherAdmin').enabled, true);
  assert.equal(candidates.some(account => account.id === 'staff'), false);
  assert.deepEqual(await f.db.select().from(f.schema.cellarMembership), before, 'grant must not rewrite memberships');
  await f.actions.setGlobalAdminAccess('otherAdmin', true);
  const grants = await f.db.select().from(f.schema.cellarGlobalAdminGrant);
  assert.equal(grants.length, 1, 'enable is idempotent');
  assert.equal(grants[0].grantedBy, 'admin');
  assert.equal(grants[0].userId, 'otherAdmin');
  assert.equal(grants[0].revokedAt, null);
  f.as('otherAdmin');
  await assert.rejects(f.actions.setGlobalAdminAccess('admin', true), /Only the configured platform owner/);
  await assert.rejects(f.actions.createCellarGroup('Not allowed'), /configured platform owner/);
  f.as('admin');
  const disabled = await f.actions.setGlobalAdminAccess('otherAdmin', false);
  assert.equal(disabled.find(account => account.id === 'otherAdmin').enabled, false);
  const [revoked] = await f.db.select().from(f.schema.cellarGlobalAdminGrant);
  assert.equal(revoked.revokedBy, 'admin');
  assert.ok(revoked.revokedAt instanceof Date);
  await f.actions.setGlobalAdminAccess('otherAdmin', true);
  assert.equal((await f.db.select().from(f.schema.cellarGlobalAdminGrant)).length, 2, 're-enable retains the earlier audit row');
})));

test('global grant covers future groups, approvals and scoped saves; revocation rejects stale sessions', () => withFixture(f => withOwner('admin', async () => {
  f.as('admin');
  await f.actions.setGlobalAdminAccess('otherAdmin', true);
  const membershipsBefore = await f.db.select().from(f.schema.cellarMembership);
  f.as('otherAdmin');
  await f.actions.switchCellarOrganisation('group');
  const snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.role, 'Group Admin');
  assert.deepEqual(snapshot.allowedSiteIds, ['pub', 'privatePub']);
  assert.ok(snapshot.data.users.some(person => person.email === 'otherAdmin@example.test' && person.allOrganisations));
  snapshot.data.threshold = 7;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  await f.actions.switchCellarOrganisation('other');
  assert.equal((await f.actions.getCellarSnapshot('other')).groupId, 'other');
  await assert.rejects(f.actions.updateCellarMember({ id: 'global:otherAdmin:group', role: 'Bar Supervisor', siteIds: ['pub'] }, 'group'), /platform owner/);
  await assert.rejects(f.actions.removeCellarMember('global:otherAdmin:group', 'group'), /platform owner/);
  f.as('staff');
  await f.actions.acceptCellarInvite(f.token);
  f.as('otherAdmin');
  const [request] = await f.actions.listCellarJoinRequests('group');
  await f.actions.reviewCellarJoinRequest('group', request.id, true);
  assert.equal((await f.workspace.getCellarMembership('staff', 'group')).role, 'Bar Supervisor');
  f.as('admin');
  const future = await f.actions.createCellarGroup('Future customer');
  f.as('otherAdmin');
  assert.equal((await f.actions.getCellarSnapshot(future.groupId)).role, 'Group Admin');
  assert.equal((await f.workspace.getCellarMemberships('otherAdmin')).length, 3);
  const stale = await f.actions.getCellarSnapshot('group');
  f.as('admin');
  await f.actions.setGlobalAdminAccess('otherAdmin', false);
  f.as('otherAdmin');
  await assert.rejects(f.actions.getCellarSnapshot('group'), /access|belong|joined|Set up your pub group/i);
  await assert.rejects(f.actions.switchCellarOrganisation('group'), /access|belong|joined|Set up your pub group/i);
  await assert.rejects(f.actions.saveCellarSnapshot(stale, stale.revision, 'group'), /access|belong|joined|Set up your pub group/i);
  await assert.rejects(f.actions.startCellarPhotoUpload({ filename: 'x.jpg', contentType: 'image/jpeg', size: 10, siteId: 'pub', documentType: 'Delivery note' }, 'group'), /Join your pub group before uploading/);
  await assert.rejects(f.actions.listCellarJoinRequests('group'), /Only a Group Admin/);
  assert.equal((await f.actions.getCellarSnapshot('other')).role, 'Group Admin');
  assert.equal(await f.workspace.getCellarMembership('otherAdmin', future.groupId), null);
  assert.deepEqual((await f.db.select().from(f.schema.cellarMembership)).filter(row => row.userId === 'otherAdmin'), membershipsBefore.filter(row => row.userId === 'otherAdmin'));
})));

test('global grant revocation restores a lower local role and its original pub scope', () => withFixture(f => withOwner('admin', async () => {
  await f.db.insert(f.schema.cellarMembership).values({ id: 'otherLimited', userId: 'otherAdmin', groupId: 'group', role: 'Bar Supervisor', siteIds: ['pub'] });
  f.as('admin');
  await f.actions.setGlobalAdminAccess('otherAdmin', true);
  f.as('otherAdmin');
  assert.equal((await f.actions.getCellarSnapshot('group')).role, 'Group Admin');
  f.as('admin');
  await assert.rejects(f.actions.updateCellarMember({ id: 'otherLimited', role: 'Site Manager', siteIds: ['pub'] }, 'group'), /platform owner/);
  await assert.rejects(f.actions.removeCellarMember('otherLimited', 'group'), /platform owner/);
  await f.actions.setGlobalAdminAccess('otherAdmin', false);
  f.as('otherAdmin');
  const after = await f.actions.getCellarSnapshot('group');
  assert.equal(after.role, 'Bar Supervisor');
  assert.deepEqual(after.allowedSiteIds, ['pub']);
  assert.equal(after.data.users.some(person => person.allOrganisations), false);
})));

test('global access panel confirms scope, calls authenticated action and keeps failed changes unchecked', async () => {
  let states = [];
  let index = 0;
  let calls = [];
  let confirmed = false;
  const previousWindow = global.window;
  global.window = { confirm: message => { assert.match(message, /existing and future organisations/); return confirmed; } };
  const initialAdmins = [{ id: 'account', name: 'Alex', email: 'alex@example.test', enabled: false }];
  const Panel = component('GlobalAdminAccessPanel', {
    react: { useState: initial => { const n = index++; if (!(n in states)) states[n] = initial; return [states[n], value => { states[n] = value; }]; } },
    '@/app/cellar-actions': { setGlobalAdminAccess: async (...args) => { calls.push(args); return [{ ...initialAdmins[0], enabled: true }]; } },
  });
  const render = () => { index = 0; return Panel({ initialAdmins }); };
  try {
    let toggle = nodes(render()).find(node => node.props?.id === 'global-access-account');
    await toggle.props.onCheckedChange(true);
    assert.equal(calls.length, 0);
    assert.equal(nodes(render()).find(node => node.props?.id === 'global-access-account').props.checked, false);
    confirmed = true;
    await toggle.props.onCheckedChange(true);
    assert.deepEqual(calls, [['account', true]]);
    assert.equal(nodes(render()).find(node => node.props?.id === 'global-access-account').props.checked, true);
    assert.ok(nodes(render()).some(node => node.props?.role === 'status'));
  } finally { global.window = previousWindow; }
});

test('only owner organisations page loads or exposes the cross-organisation admin directory', async () => {
  const source = fs.readFileSync(path.join(root, 'src/app/organisations/page.tsx'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  let owner = false;
  let directoryReads = 0;
  const mocks = {
    '@/lib/cellar-owner': { canManageCustomerOrganisations: () => owner },
    '@/lib/cellar-global-access': { globalAdminCandidates: async () => { directoryReads++; return [{ id: 'secret-admin', name: 'Admin', email: 'admin@example.test', enabled: false }]; } },
    '@/lib/auth': { getUser: async () => ({ id: 'member', email: 'member@example.test', emailVerified: true }) },
    '@/lib/cellar-workspace': { getCellarMemberships: async () => [], getCellarMembership: async () => null },
    '@/components/cellar-book/OrganisationsView': { __esModule: true, default: 'OrganisationsView' },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
    'next/navigation': { redirect: () => { throw Error('redirect'); } },
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(id => mocks[id], mod, mod.exports);
  const regular = await mod.exports.default({ searchParams: Promise.resolve({}) });
  assert.equal(regular.props.globalAdmins, null);
  assert.equal(directoryReads, 0, 'ordinary and globally granted admins must not query the cross-customer account directory');
  owner = true;
  const ownerPage = await mod.exports.default({ searchParams: Promise.resolve({}) });
  assert.equal(ownerPage.props.globalAdmins[0].id, 'secret-admin');
  assert.equal(directoryReads, 1);
});

test('failed global access change never displays an enabled switch or success notice', async () => {
  let states = [];
  let index = 0;
  const previousWindow = global.window;
  global.window = { confirm: () => true };
  const initialAdmins = [{ id: 'account', name: 'Alex', email: 'alex@example.test', enabled: false }];
  const Panel = component('GlobalAdminAccessPanel', {
    react: { useState: initial => { const n = index++; if (!(n in states)) states[n] = initial; return [states[n], value => { states[n] = value; }]; } },
    '@/app/cellar-actions': { setGlobalAdminAccess: async () => { throw Error('Only the configured platform owner'); } },
  });
  const render = () => { index = 0; return Panel({ initialAdmins }); };
  try {
    await nodes(render()).find(node => node.props?.id === 'global-access-account').props.onCheckedChange(true);
    const tree = render();
    assert.equal(nodes(tree).find(node => node.props?.id === 'global-access-account').props.checked, false);
    assert.ok(nodes(tree).some(node => node.props?.role === 'alert'));
    assert.equal(nodes(tree).some(node => node.props?.role === 'status'), false);
  } finally { global.window = previousWindow; }
});

test('global admins can copy catalogues without local membership and lose that power on revocation', () => withFixture(f => withOwner('admin', async () => {
  await catalogueFixture(f);
  f.as('otherAdmin');
  assert.match((await f.actions.copyCellarCatalogue('group', 'other')).error, /Group Admin in both/);
  f.as('admin');
  await f.actions.setGlobalAdminAccess('otherAdmin', true);
  f.as('otherAdmin');
  assert.deepEqual(await f.actions.copyCellarCatalogue('group', 'other'), { suppliers: 1, products: 1, skipped: 1 });
  const copied = (await f.actions.getCellarSnapshot('other')).data.products;
  assert.equal(copied.length, 1);
  assert.equal(copied[0].cost, 125.75);
  f.as('admin');
  await f.actions.setGlobalAdminAccess('otherAdmin', false);
  f.as('otherAdmin');
  assert.match((await f.actions.copyCellarCatalogue('group', 'other')).error, /Group Admin in both/);
})));

test('missing grant schema fails closed and migration never enables users automatically', () => withFixture(async f => {
  assert.equal((await f.db.select().from(f.schema.cellarGlobalAdminGrant)).length, 0);
  assert.equal(await f.workspace.getCellarMembership('otherAdmin', 'group'), null);
  await f.pg.exec('DROP TABLE cellar_global_admin_grant');
  await assert.rejects(f.workspace.getCellarMembership('otherAdmin', 'group'));
  await f.pg.exec(fs.readFileSync(path.join(root, 'migrations/0003_global_admin_access.sql'), 'utf8'));
  await f.pg.exec(fs.readFileSync(path.join(root, 'migrations/0003_global_admin_access.sql'), 'utf8'));
  assert.equal((await f.db.select().from(f.schema.cellarGlobalAdminGrant)).length, 0);
  assert.equal(await f.workspace.getCellarMembership('otherAdmin', 'group'), null);
}));

test('manual-only intake creates an unsaved draft, preserves old drafts and offers no file or camera controls', () => withFixture(async f => {
  let states = [];
  let index = 0;
  let permitted = ['upload-any'];
  let savedDrafts;
  let destination;
  let closed;
  const oldDraft = { id: 'old-scanned-draft', source: 'scan', document: { id: 'old-document' } };
  const data = { sites: [{ id: 'pub', name: 'Our pub' }, { id: 'foreign', name: 'Private pub' }], suppliers: [{ id: 'supplier', name: 'Supplier', archived: false }, { id: 'retired', name: 'Retired', archived: true }], products: [] };
  const Dialog = component('UploadDocumentDialog', {
    react: { useState: initial => { const n = index++; if (!(n in states)) states[n] = initial; return [states[n], value => { states[n] = value; }]; } },
    'next/navigation': { useRouter: () => ({ push: path => { destination = path; } }) },
    '@/lib/cellar-upload': f.load('@/lib/cellar-upload'),
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, siteId: 'group', reviewDrafts: [oldDraft], lastSupplierId: 'supplier', setLastSupplierId: () => {}, setReviewDrafts: drafts => { savedDrafts = drafts; }, canDo: action => permitted.includes(action), allowedSiteIds: ['pub'] }) },
  });
  const props = { open: true, onOpenChange: value => { closed = value; } };
  const render = () => { index = 0; const inner = Dialog(props); return inner.type(inner.props); };
  let tree = render();
  assert.equal(nodes(tree).some(node => node.type === 'input' && node.props.type === 'file'), false);
  assert.equal(nodes(tree).some(node => node.props?.capture || node.props?.onDrop), false);
  const selections = nodes(tree).filter(node => node.props?.onValueChange);
  assert.equal(selections.length, 3);
  assert.equal(selections[0].props.value, 'supplier');
  assert.equal(selections[1].props.value, 'pub');
  selections[2].props.onValueChange('Credit note');
  tree = render();
  const submit = nodes(tree).find(node => node.props?.onClick && node.props?.disabled !== undefined);
  assert.equal(submit.props.disabled, false);
  submit.props.onClick();
  assert.equal(savedDrafts.length, 2);
  assert.equal(savedDrafts[0], oldDraft, 'existing scan drafts must not be removed');
  assert.equal(savedDrafts[1].source, 'manual');
  assert.equal(savedDrafts[1].reviewStatus, 'Unsaved');
  assert.equal(savedDrafts[1].document.type, 'Credit note');
  assert.equal(savedDrafts[1].document.siteId, 'pub');
  assert.equal(savedDrafts[1].document.supplierId, 'supplier');
  assert.equal(destination, '/inbox/review');
  assert.equal(closed, false);
  assert.equal(Dialog({ ...props, open: false }), null);

  // Delivery-only users cannot switch to invoices, even with a stale event.
  states = []; permitted = ['upload-delivery'];
  tree = render();
  nodes(tree).filter(node => node.props?.onValueChange)[2].props.onValueChange('Invoice');
  assert.equal(nodes(render()).filter(node => node.props?.onValueChange)[2].props.value, 'Delivery note');
  permitted = [];
  tree = render();
  const denied = nodes(tree).find(node => node.props?.onClick && node.props?.disabled !== undefined);
  assert.equal(denied.props.disabled, true);
  savedDrafts = undefined;
  denied.props.onClick();
  assert.equal(savedDrafts, undefined);

  permitted = ['upload-any']; states = [];
  data.suppliers = [];
  assert.equal(nodes(render()).find(node => node.props?.onClick && node.props?.disabled !== undefined).props.disabled, true);
}));

test('settings no longer exposes a document scan tab or scan CTA', () => {
  const Settings = component('SettingsView', {
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [], suppliers: [], users: [], products: [], documents: [] }, role: 'Group Admin', groupName: 'Our group', allowedSiteIds: [], canDo: () => true, canForRole: () => true, setRolePermission() {}, setThreshold() {} }) },
  });
  const tree = Settings();
  assert.equal(nodes(tree).some(node => node.props?.value === 'scan'), false);
  const source = fs.readFileSync(path.join(root, 'src/components/cellar-book/SettingsView.tsx'), 'utf8');
  assert.equal(source.includes('Start a document scan'), false);
});

test('spirit bottle input preserves typed decimals and converts legacy case stock without rounding', () => {
  for (const bottlesPerUnit of [1, 6, 12]) {
    let quantity = 0, state, calls = [];
    const View = component('SpiritCountInput', {
      react: { useState: initial => [state ??= initial, next => { state = next; }] },
      '@/lib/cellar-data': { productLabel: product => product.name },
    });
    const props = () => ({ product: { name: 'Gin', pack: '700ml' }, quantity, bottlesPerUnit, readOnly: false, onChange: value => { quantity = value; calls.push(value); } });
    const input = () => nodes(View(props())).find(n => n.props?.['aria-label']?.startsWith('Counted bottles'));
    assert.equal(input().props.value, '');
    assert.equal(input().props.inputMode, 'decimal');
    for (const [text, bottles] of [['.', 0], ['.1', .1], ['.5', .5], ['2.', 2], ['2.5', 2.5], ['6.1', 6.1]]) {
      input().props.onChange({ target: { value: text } });
      assert.equal(input().props.value, text, 'typing must not remove the decimal point');
      assert.ok(Math.abs(quantity * bottlesPerUnit - bottles) < 1e-10);
    }
    const previousCalls = calls.length;
    for (const text of ['-1', 'abc', 'Infinity', '1.2.3']) input().props.onChange({ target: { value: text } });
    assert.equal(calls.length, previousCalls);
    input().props.onChange({ target: { value: '' } });
    assert.equal(quantity, 0);
    assert.equal(input().props.value, '');
    // Remote updates/reopening show fractions rather than rounding to full bottles.
    quantity = 1.5 / bottlesPerUnit;
    input(); // render-phase derived-state update
    assert.equal(input().props.value, '1.5');
    const readOnly = View({ ...props(), readOnly: true });
    assert.equal(nodes(readOnly).some(n => n.props?.['aria-label']?.startsWith('Counted bottles')), false);
    assert.match(JSON.stringify(readOnly), /1.5/);
  }
});

test('spirit stock sheets use decimal bottles for each and legacy cases across count types and locations', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  const locations = f.load('@/lib/cellar-count-locations');
  const Group = Symbol('SizeGroup'), SpiritInput = Symbol('SpiritInput');
  for (const type of ['Full', 'Spot', 'Order check']) for (const unit of ['each', 'case']) {
    const product = { id: 'gin', name: 'Gin', category: 'Spirits', supplierId: 'supplier', pack: '6 x 700ml', containerMl: 700, bottlesPerCase: 6, unit, cost: 12, par: 3, stock: { pub: 0 }, opening: {} };
    let count = { id: 'count', date: '2026-11-18', siteId: 'pub', type, status: 'In progress', takenBy: 'Admin', quantities: { gin: 0 }, expected: { gin: 2 }, locations: locations.freshCountLocations() };
    let stateIndex, csv;
    const View = component('StockTakeView', {
    '@/lib/cellar-count-range': f.load('@/lib/cellar-count-range'),
    '@/lib/cellar-count-progress': f.load('@/lib/cellar-count-progress'),
      react: { useEffect: () => {}, useState: initial => [stateIndex++ === 1 ? { countId: 'count', id: 'area-1' } : initial, () => {}] },
      '@/lib/cellar-data': lib,
      '@/lib/cellar-count-locations': locations,
      '@/lib/cellar-unlisted-count': f.load('@/lib/cellar-unlisted-count'),
      '@/lib/cellar-count-sections': f.load('@/lib/cellar-count-sections'),
      '@/lib/cellar-product-sizes': f.load('@/lib/cellar-product-sizes'),
      '@/lib/cellar-draught-types': f.load('@/lib/cellar-draught-types'),
      '@/lib/cellar-draught-count': f.load('@/lib/cellar-draught-count'),
      '@/components/cellar-book/StockCountSizeGroup': { __esModule: true, default: Group },
      '@/components/cellar-book/SpiritCountInput': { __esModule: true, default: SpiritInput },
      '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, money: String, downloadCsv: (...args) => { csv = args; } },
      '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [{ id: 'pub', name: 'Pub' }], suppliers: [{ id: 'supplier', name: 'Supplier' }], products: [product], counts: [count] }, siteId: 'pub', allowedSiteIds: ['pub'], canDo: () => true, role: 'Group Admin', updateCount: c => { count = c; } }) },
    });
    const render = () => { stateIndex = 0; return View(); };
    const input = () => nodes(nodes(render()).find(n => n.type === Group).props.children(product)).find(n => n.type === SpiritInput);
    const scale = unit === 'case' ? 6 : 1;
    assert.equal(input().props.bottlesPerUnit, scale);
    assert.equal(input().props.readOnly, false);
    input().props.onChange(.1 / scale);
    assert.equal(count.locations[1].quantities.gin, .1 / scale);
    input().props.onChange(.5 / scale);
    assert.equal(count.quantities.gin, .5 / scale);
    assert.equal(count.locations[0].quantities.gin, undefined, 'other locations are unchanged');
    nodes(render()).find(n => [n.props?.children].flat().some(c => typeof c === 'string' && c.trim() === 'Export CSV')).props.onClick();
    assert.equal(csv[1][1].at(-1), .5 / scale);
    count = { ...count, status: 'Complete' };
    assert.equal(input().props.readOnly, true);
  }
}));

test('fractional spirit bottle counts survive save, reload, completion and PDF export', () => withFixture(async f => {
  f.as('admin');
  const payload = f.workspace.emptyCellarPayload();
  payload.data.sites = [{ id: 'pub', name: 'Pub' }, { id: 'privatePub', name: 'Other pub' }];
  payload.data.suppliers = [{ id: 'supplier', name: 'Supplier', sites: ['pub'], categories: ['Spirits'] }];
  payload.data.products = [{ id: 'gin', name: 'Gin', category: 'Spirits', supplierId: 'supplier', pack: '700ml', unit: 'each', cost: 20, par: 3, stock: { pub: 10, privatePub: 17 }, opening: {} }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  const locations = f.load('@/lib/cellar-count-locations');
  let count = { id: 'count', date: '2026-11-18', siteId: 'pub', type: 'Full', status: 'In progress', takenBy: 'Admin', quantities: { gin: 0 }, expected: { gin: 10 }, locations: locations.freshCountLocations() };
  count = locations.setCountLocationQuantity(count, 'area-0', 'gin', .1);
  count = locations.setCountLocationQuantity(count, 'area-1', 'gin', .5);
  let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.data.counts = [count];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.counts[0].quantities.gin, .6);
  assert.equal(snapshot.data.products[0].stock.pub, 10, 'saving progress does not post stock');
  snapshot.data.counts[0] = reviewedTestCount(f, snapshot.data.counts[0]);
  snapshot.data.counts[0].status = 'Complete';
  snapshot.data.products[0].stock.pub = snapshot.data.counts[0].quantities.gin;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].stock.pub, .6);
  assert.equal(snapshot.data.products[0].stock.privatePub, 17);
  const pdf = f.load('@/lib/cellar-count-pdf').createStockCountPdf({ count: snapshot.data.counts[0], products: snapshot.data.products, suppliers: snapshot.data.suppliers, siteName: 'Pub', blank: false }).output();
  assert.match(pdf, /Cellar: 0.1/); assert.match(pdf, /Bar: 0.5/);
}));

test('pub stocktake ranges are reversible and excluded lines are not zero counts', () => withFixture(async f => {
  const range = f.load('@/lib/cellar-count-range');
  const products = [{ id: 'gin', name: 'Café Gin', flavour: 'Lemon', category: 'Spirits', pack: '700ml', supplierId: 'supplier' }, { id: 'gin-large', name: 'Café Gin', category: 'Spirits', unit: 'each', pack: '1 litre', supplierId: 'supplier' }];
  assert.equal(range.matchesCountSearch(products[0], 'CAFE 700 lemon'), true);
  assert.equal(range.matchesCountSearch(products[0], 'wholesale', 'Wholesale drinks'), true);
  assert.equal(range.matchesCountSearch(products[0], 'gin 1 litre'), false);
  const count = { id: 'c', status: 'In progress', quantities: { gin: .5, 'gin-large': 2 }, expected: { gin: 3, 'gin-large': 1 }, locations: [{ id: 'bar', name: 'Bar', quantities: { gin: .5, 'gin-large': 2 } }] };
  const removed = range.setCountProductSold(count, 'gin', false);
  assert.deepEqual(range.includedCountEntries(removed), [['gin-large', 2]]);
  assert.deepEqual(removed.quantities, count.quantities);
  assert.deepEqual(removed.locations, count.locations);
  assert.deepEqual(range.setCountProductSold(removed, 'gin', true).quantities, count.quantities);
  assert.equal(range.validCountExclusions(removed, count), true);
  assert.equal(range.validCountExclusions({ ...removed, excludedProductIds: ['foreign'] }, count), false);
  assert.equal(range.validCountExclusions({ ...removed, excludedProductIds: ['gin', 'gin'] }, count), false);
  assert.equal(range.validCountExclusions(count, removed), false, 'older clients cannot silently erase removed lines');
  assert.equal(range.validCountExclusions({ ...removed, status: 'Complete', excludedProductIds: [] }, { ...removed, status: 'Complete' }), false);
  const { productsForSiteCount } = f.load('@/lib/cellar-count-products');
  const suppliers = [{ id: 'supplier', sites: ['pub', 'other'] }];
  const site = range.setSiteProductSold({ id: 'pub' }, 'gin', false);
  assert.deepEqual(productsForSiteCount(products, suppliers, 'pub', undefined, site.stockCountExcludedProductIds).map(p => p.id), ['gin-large']);
  assert.equal(productsForSiteCount(products, suppliers, 'other').length, 2);
  assert.deepEqual(range.setSiteProductSold(site, 'gin', true).stockCountExcludedProductIds, []);
  const compare = f.load('@/lib/cellar-count-comparison').compareStockCounts({ ...removed, siteId: 'pub' }, { ...count, id: 'old', siteId: 'pub' });
  assert.equal(compare.find(row => row.productId === 'gin').current, null);
  assert.equal(compare.find(row => row.productId === 'gin').difference, null);
  const report = f.load('@/lib/cellar-count-pdf').createStockCountPdf({ count: { ...removed, date: '2026-11-18', type: 'Full', takenBy: 'Staff' }, products, suppliers, siteName: 'Pub', blank: false }).output();
  assert.doesNotMatch(report, /700ml/); assert.match(report, /1 litre/);
}));

test('stocktake provider removes only this pub and completion leaves removed ledger balances untouched', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  const data = lib.createEmptyState();
  data.sites = [{ id: 'pub', name: 'Pub' }, { id: 'other', name: 'Other' }];
  data.products = [{ id: 'gin', stock: { pub: 7, other: 9 } }, { id: 'beer', stock: { pub: 4, other: 8 } }];
  data.counts = [{ id: 'c', siteId: 'pub', status: 'In progress', quantities: { gin: .5, beer: 2 }, expected: { gin: 7, beer: 4 } }];
  let state = data;
  function api(role = 'Stock Taker', allowedSiteIds = ['pub']) {
    const Provider = component('CellarBookProvider', {
      react: { createContext: () => ({ Provider: 'Provider' }), useState: initial => [initial, next => { if (typeof next === 'function') state = next(state); }], useMemo: fn => fn(), useRef: current => ({ current }), useCallback: fn => fn, useEffect: () => {} },
      '@/lib/cellar-data': lib,
      '@/lib/cellar-count-range': f.load('@/lib/cellar-count-range'),
    '@/lib/cellar-count-progress': f.load('@/lib/cellar-count-progress'),
      '@/lib/cellar-unlisted-count': f.load('@/lib/cellar-unlisted-count'),
    });
    return Provider({ snapshot: { data: state, operations: {}, reviewDrafts: [], role, allowedSiteIds, rolePermissionOverrides: {}, memberName: 'Staff', revision: 1, groupId: 'group' }, children: null }).props.value;
  }
  assert.equal(api('Bar Supervisor').setStockCountProductSold('c', 'gin', false), false);
  assert.equal(api('Stock Taker', ['other']).setStockCountProductSold('c', 'gin', false), false);
  assert.equal(api().setStockCountProductSold('c', 'gin', false), true);
  assert.deepEqual(state.sites[0].stockCountExcludedProductIds, ['gin']);
  assert.equal(state.sites[1].stockCountExcludedProductIds, undefined);
  assert.equal(state.products[0].stock.pub, 7);
  assert.equal(api().setStockCountProductSold('c', 'gin', true), true);
  assert.equal(state.counts[0].quantities.gin, .5);
  assert.deepEqual(state.counts[0].excludedProductIds, []);
  assert.equal(api().setStockCountProductSold('c', 'gin', false), true);
  api().completeCount(reviewedTestCount(f, state.counts[0]));
  assert.equal(state.products[0].stock.pub, 7);
  assert.equal(state.products[0].stock.other, 9);
  assert.equal(state.products[1].stock.pub, 2);
  assert.equal(state.counts[0].status, 'Complete');
  assert.equal(api().setStockCountProductSold('c', 'gin', true), false);
}));

test('assigned stock takers persist pub ranges without pub-edit permission; foreign sites and completed exclusions are protected', () => withFixture(async f => {
  f.as('admin');
  const payload = f.workspace.emptyCellarPayload();
  payload.data.sites = [{ id: 'pub', name: 'Pub', draughtLines: [] }, { id: 'privatePub', name: 'Private', draughtLines: [] }];
  payload.data.suppliers = [{ id: 'supplier', name: 'Supplier', sites: ['pub', 'privatePub'], categories: ['Spirits'] }];
  payload.data.products = [{ id: 'gin', name: 'Gin', category: 'Spirits', supplierId: 'supplier', pack: '700ml', unit: 'each', cost: 10, par: 3, stock: { pub: 7, privatePub: 9 }, opening: {} }];
  payload.data.counts = [{ id: 'c', date: '2026-11-18', siteId: 'pub', type: 'Full', status: 'In progress', takenBy: 'Staff', quantities: { gin: .5 }, expected: { gin: 7 } }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarMembership).values({ id: 'counter', userId: 'staff', groupId: 'group', role: 'Stock Taker', siteIds: ['pub'] });
  f.as('staff');
  let snapshot = await f.actions.getCellarSnapshot('group');
  const invalid = structuredClone(snapshot); invalid.data.sites[0].name = 'Renamed';
  await assert.rejects(f.actions.saveCellarSnapshot(invalid, snapshot.revision, 'group'), /pub details/);
  const foreign = structuredClone(snapshot); foreign.data.sites.push({ id: 'privatePub', name: 'Private', stockCountExcludedProductIds: ['gin'] });
  await assert.rejects(f.actions.saveCellarSnapshot(foreign, snapshot.revision, 'group'), /add or remove pubs/);
  snapshot.data.sites[0].stockCountExcludedProductIds = ['gin'];
  snapshot.data.counts[0].excludedProductIds = ['gin'];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.deepEqual(snapshot.data.sites[0].stockCountExcludedProductIds, ['gin']);
  assert.equal(snapshot.data.counts[0].quantities.gin, .5);
  const stale = structuredClone(snapshot); delete stale.data.counts[0].excludedProductIds;
  await assert.rejects(f.actions.saveCellarSnapshot(stale, snapshot.revision, 'group'), /reload older tabs/);
  const newCount = structuredClone(snapshot); newCount.data.counts.unshift({ ...newCount.data.counts[0], id: 'new', excludedProductIds: [] });
  await assert.rejects(f.actions.saveCellarSnapshot(newCount, snapshot.revision, 'group'), /New stocktakes/);
  newCount.data.counts[0].excludedProductIds = ['gin'];
  await f.actions.saveCellarSnapshot(newCount, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.deepEqual(snapshot.data.counts[0].excludedProductIds, ['gin'], 'creation and first removal may autosave together');
  const badCompletion = structuredClone(snapshot); badCompletion.data.counts[0] = reviewedTestCount(f, badCompletion.data.counts[0]); badCompletion.data.counts[0].status = 'Complete'; badCompletion.data.products[0].stock.pub = .5;
  await assert.rejects(f.actions.saveCellarSnapshot(badCompletion, snapshot.revision, 'group'), /ledger balances unchanged/);
  // Restore is explicit and reversible, without losing the entered fraction.
  snapshot.data.sites[0].stockCountExcludedProductIds = [];
  snapshot.data.counts[0].excludedProductIds = [];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.counts[0].quantities.gin, .5);
  snapshot.data.sites[0].stockCountExcludedProductIds = ['gin']; snapshot.data.counts[0].excludedProductIds = ['gin'];
  snapshot.data.counts[0] = reviewedTestCount(f, snapshot.data.counts[0]);
  snapshot.data.counts[0].status = 'Complete';
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].stock.pub, 7);
  const completed = structuredClone(snapshot); completed.data.counts[0].excludedProductIds = [];
  await assert.rejects(f.actions.saveCellarSnapshot(completed, snapshot.revision, 'group'), /Completed sheets/);
  f.as('admin');
  const all = await f.actions.getCellarSnapshot('group');
  assert.equal(all.data.sites.find(site => site.id === 'privatePub').stockCountExcludedProductIds, undefined);
  assert.equal(all.data.products[0].stock.privatePub, 9);
  await f.db.insert(f.schema.cellarMembership).values({ id: 'viewer', userId: 'wrongEmail', groupId: 'group', role: 'Bar Supervisor', siteIds: ['pub'] });
  f.as('wrongEmail');
  const viewer = await f.actions.getCellarSnapshot('group'); viewer.data.sites[0].stockCountExcludedProductIds = [];
  await assert.rejects(f.actions.saveCellarSnapshot(viewer, viewer.revision, 'group'), /stocktake product range/);
  f.as('otherAdmin');
  await assert.rejects(f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group'), /access/);
}));

test('stocktake search filters rows not totals or exports; removal is confirmed and new sheets use this pub range', () => withFixture(async f => {
  const products = [
    { id: 'gin', name: 'Gin', category: 'Spirits', pack: '700ml', unit: 'each', supplierId: 'supplier', cost: 10, par: 3, stock: { pub: 7 } },
    { id: 'beer', name: 'Beer', category: 'Bottled Beer', pack: '330ml', unit: 'each', supplierId: 'supplier', cost: 1, par: 5, stock: { pub: 4 } },
  ];
  const range = f.load('@/lib/cellar-count-range');
  let count = { id: 'c', date: '2026-11-18', siteId: 'pub', type: 'Full', status: 'In progress', takenBy: 'Staff', quantities: { gin: .5, beer: 2 }, expected: { gin: 7, beer: 4 } };
  count.progress = { total: ['gin', 'beer'] };
  let site = { id: 'pub', name: 'Pub', stockCountExcludedProductIds: [] };
  let query = '', target = '', stateIndex, csv, added, calls = [];
  const Group = Symbol('SizeGroup');
  const View = component('StockTakeView', {
    react: { useEffect: () => {}, useState: initial => { const n = stateIndex++; return [n === 8 ? query : n === 9 ? target : initial, value => { if (n === 8) query = value; if (n === 9) target = value; }]; } },
    '@/lib/cellar-count-range': range,
    '@/lib/cellar-count-progress': f.load('@/lib/cellar-count-progress'),
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-count-locations': f.load('@/lib/cellar-count-locations'),
    '@/lib/cellar-count-comparison': f.load('@/lib/cellar-count-comparison'),
    '@/lib/cellar-count-products': f.load('@/lib/cellar-count-products'),
    '@/lib/cellar-unlisted-count': f.load('@/lib/cellar-unlisted-count'),
    '@/lib/cellar-count-sections': f.load('@/lib/cellar-count-sections'),
    '@/lib/cellar-product-sizes': f.load('@/lib/cellar-product-sizes'),
    '@/lib/cellar-draught-types': f.load('@/lib/cellar-draught-types'),
    '@/lib/cellar-draught-count': f.load('@/lib/cellar-draught-count'),
    '@/components/cellar-book/StockCountSizeGroup': { __esModule: true, default: Group },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, money: String, downloadCsv: (...args) => { csv = args; } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [site], products, suppliers: [{ id: 'supplier', name: 'Wholesale', sites: ['pub'] }], counts: [count] }, siteId: 'pub', role: 'Stock Taker', allowedSiteIds: ['pub'], canDo: () => true, addCount: value => { added = value; }, setStockCountProductSold: (countId, productId, sold) => { calls.push([countId, productId, sold]); site = range.setSiteProductSold(site, productId, sold); count = range.setCountProductSold(count, productId, sold); return true; } }) },
    sonner: { toast: { success: () => {} } },
  });
  const render = () => { stateIndex = 0; return View(); };
  const button = (tree, text) => nodes(tree).find(n => [n.props?.children].flat().some(c => typeof c === 'string' && c.trim() === text));
  nodes(render()).find(n => n.props?.id === 'stocktake-search').props.onChange({ target: { value: 'gin 700' } });
  let tree = render();
  assert.deepEqual(nodes(tree).filter(n => n.type === Group).flatMap(n => n.props.products.map(p => p.id)), ['gin']);
  button(tree, 'Export CSV').props.onClick();
  assert.equal(csv[1].length, 3, 'search must not omit unmatched included products from sheet exports');
  const group = nodes(tree).find(n => n.type === Group);
  const row = group.props.children(products[0]);
  nodes(row).find(n => n.props?.['aria-label']?.startsWith('Not sold at this pub:')).props.onClick();
  assert.equal(calls.length, 0, 'clicking remove only opens confirmation');
  assert.equal(target, 'gin');
  button(render(), 'Remove from this pub').props.onClick();
  assert.deepEqual(calls, [['c', 'gin', false]]);
  tree = render();
  assert.equal(nodes(tree).filter(n => n.type === Group).length, 0);
  assert.match(JSON.stringify(tree), /No products match your search/);
  button(tree, 'Clear search').props.onClick();
  assert.deepEqual(nodes(render()).filter(n => n.type === Group).flatMap(n => n.props.products.map(p => p.id)), ['beer']);
  button(render(), 'Export CSV').props.onClick();
  assert.equal(csv[1].length, 2, 'removed products excluded from report');
  button(render(), 'Start count').props.onClick();
  assert.deepEqual(Object.keys(added.quantities), ['beer'], 'future sheet excludes only this pub’s removed IDs');
  nodes(render()).find(n => n.props?.['aria-label']?.startsWith('Restore Gin')).props.onClick();
  assert.equal(count.quantities.gin, .5);
  assert.deepEqual(count.excludedProductIds, []);
  assert.equal(nodes(render()).filter(n => n.type === Group).length, 2);
  count = { ...count, status: 'Complete' };
  tree = render();
  for (const g of nodes(tree).filter(n => n.type === Group)) for (const p of g.props.products) assert.equal(nodes(g.props.children(p)).some(n => n.props?.['aria-label']?.startsWith('Not sold at this pub:')), false);
}));

test('count progress distinguishes blank, confirmed zero, partial locations and exact reviewed quantities', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-count-progress');
  const range = f.load('@/lib/cellar-count-range');
  let count = { id: 'c', siteId: 'pub', status: 'In progress', quantities: { gin: 0, beer: 0 }, expected: { gin: 4, beer: 0 }, progress: {}, locations: [{ id: 'cellar', name: 'Cellar', quantities: {} }, { id: 'bar', name: 'Bar', quantities: {} }] };
  assert.equal(lib.uncheckedCountCells(count).length, 4);
  count = lib.recordCountQuantity(count, 'bar', 'gin', .5);
  assert.equal(lib.areaChecked(count, 'gin', 'bar'), true);
  assert.equal(lib.productChecked(count, 'gin'), false);
  count = lib.recordCountQuantity(count, 'cellar', 'gin', 0);
  assert.equal(lib.productChecked(count, 'gin'), true);
  assert.equal(count.quantities.gin, .5);
  count = lib.recordCountQuantity(count, 'cellar', 'gin', 0, false);
  assert.equal(lib.productChecked(count, 'gin'), false, 'clearing zero is not checked');
  count = lib.markCountChecked(count, 'cellar', 'gin', true);
  assert.equal(lib.uncheckedCountCells(count).length, 2);
  assert.deepEqual(lib.largeCountDifferences(count).map(line => line.productId), ['gin']);
  count = range.setCountProductSold(count, 'beer', false);
  assert.equal(lib.uncheckedCountCells(count).length, 0, 'removed products do not block completion');
  count = { ...count, completionReview: lib.countReviewKey(count), largeVarianceAcknowledgement: lib.countReviewKey(count) };
  assert.equal(lib.canCompleteReviewedCount(count), true);
  assert.equal(lib.canCompleteReviewedCount({ ...count, quantities: { ...count.quantities, gin: .1 } }), false);
  assert.equal(lib.canCompleteReviewedCount(lib.markCountChecked(count, 'bar', 'gin', false)), false);
  assert.equal(lib.canCompleteReviewedCount({ ...count, expected: { gin: 9, beer: 0 } }), false);
  assert.equal(lib.validCountProgress({ ...count, progress: { foreign: ['gin'] } }), false);
  assert.equal(lib.validCountProgress({ ...count, progress: { bar: ['gin', 'gin'] } }), false);
  assert.equal(lib.validCountProgress({ ...count, progress: undefined }, count), false);
  assert.equal(lib.productChecked({ ...count, progress: undefined, status: 'Complete' }, 'gin'), true, 'old completed reports remain readable');
  assert.equal(lib.productChecked({ ...count, progress: undefined }, 'gin'), false, 'no checks invented for unfinished old sheets');
  count = range.setCountProductSold(count, 'beer', true);
  assert.equal(lib.uncheckedCountCells(count).length, 2, 'restored unchecked products require checking');
  const extra = f.load('@/lib/cellar-count-locations').addCountLocation(count, 'Upstairs', 'up');
  assert.equal(lib.uncheckedCountCells(extra).length, 4, 'a new area needs real checks for every included product');
}));

test('supplier orders include only fully checked products and retain stock-unit rounding and pub pars', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-count-progress');
  const products = [
    { id: 'gin', name: 'Gin', pack: '700ml', unit: 'each', supplierId: 'z', par: 8, parBySite: { pub: 3 } },
    { id: 'beer', name: 'Beer', pack: '24 x 330ml', unit: 'case', supplierId: 'a', par: 3 },
    { id: 'unchecked', name: 'Unchecked', supplierId: 'a', par: 100 },
    { id: 'removed', name: 'Removed', supplierId: 'a', par: 100 },
  ];
  const count = { id: 'c', siteId: 'pub', date: '2026-11-18', status: 'In progress', quantities: { gin: .5, beer: 1.25, unchecked: 0, removed: 0 }, expected: {}, excludedProductIds: ['removed'], progress: { total: ['gin', 'beer', 'removed'] } };
  const suppliers = [{ id: 'a', name: 'Alpha supplier' }, { id: 'z', name: 'Zulu supplier' }];
  assert.deepEqual(lib.countOrders(count, products, suppliers).map(line => [line.product.id, line.suggestedOrder]), [['beer', 2], ['gin', 3]]);
  let csv;
  const View = component('StockCountOrders', {
    '@/lib/cellar-count-progress': lib,
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-utils': { formatQuantity: String, downloadCsv: (...args) => { csv = args; } },
  });
  const tree = View({ count, products, suppliers, siteName: 'Pub' });
  const exports = nodes(tree).filter(n => n.props?.children === 'Export this supplier’s order');
  assert.equal(exports.length, 2);
  exports[0].props.onClick();
  assert.equal(csv[1].length, 2);
  assert.equal(csv[1][1][2], 'Alpha supplier');
  assert.equal(csv[1][1][3], 'Beer');
  assert.equal(csv[1][1][7], 2);
  assert.equal(csv[1][1][9], 'Provisional - in progress');
  assert.doesNotMatch(JSON.stringify(tree), /Order 100/);
}));

test('completion review blocks unchecked locations, lists large differences and ties confirmation to the current sheet', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-count-progress');
  const products = [{ id: 'gin', name: 'Gin', pack: '700ml', category: 'Spirits' }];
  let count = { id: 'c', siteId: 'pub', status: 'In progress', quantities: { gin: .5 }, expected: { gin: 4 }, progress: {}, locations: [{ id: 'bar', name: 'Bar', quantities: { gin: .5 } }] };
  let completed, located, acknowledged = "";
  const View = component('StockCountReview', {
    react: { useState: () => [acknowledged, next => { acknowledged = next; }] },
    '@/lib/cellar-count-progress': lib,
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-unlisted-count': f.load('@/lib/cellar-unlisted-count'),
  });
  const render = () => View({ count, products, open: true, onOpenChange: () => {}, onComplete: value => { completed = value; }, onLocate: (...args) => { located = args; } });
  const confirm = tree => nodes(tree).find(n => [n.props?.children].flat().some(v => typeof v === 'string' && v.includes('Confirm reviewed')));
  assert.equal(confirm(render()).props.disabled, true);
  nodes(render()).find(n => n.props?.children?.[0] === 'Gin · 700ml').props.onClick();
  assert.deepEqual(located, ['gin', 'bar']);
  count = lib.markCountChecked(count, 'bar', 'gin', true);
  assert.equal(confirm(render()).props.disabled, true);
  confirm(render()).props.onClick(); assert.equal(completed, undefined);
  nodes(render()).find(n => n.props?.["aria-label"] === "I have checked and accept the large stock variances").props.onCheckedChange(true);
  assert.equal(confirm(render()).props.disabled, false);
  assert.match(JSON.stringify(render()), /Recheck item/);
  confirm(render()).props.onClick();
  assert.equal(lib.canCompleteReviewedCount(completed), true);
  assert.equal(lib.canCompleteReviewedCount({ ...completed, quantities: { gin: 4 } }), false);
}));

test('server records real saved actors/values, ignores forged history and blocks stale/unreviewed completion', () => withFixture(async f => {
  f.as('admin');
  const payload = f.workspace.emptyCellarPayload();
  payload.data.sites = [{ id: 'pub', name: 'Pub' }, { id: 'privatePub', name: 'Private' }];
  payload.data.suppliers = [{ id: 'supplier', name: 'Supplier', sites: ['pub'], categories: ['Spirits'] }];
  payload.data.products = [{ id: 'gin', name: 'Gin', pack: '700ml', category: 'Spirits', supplierId: 'supplier', unit: 'each', cost: 20, par: 3, stock: { pub: 7, privatePub: 9 }, opening: {} }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.data.counts = [{ id: 'c', siteId: 'pub', date: '2026-11-18', type: 'Full', status: 'In progress', takenBy: 'forged', quantities: { gin: 0 }, expected: { gin: 7 }, progress: {}, locations: [{ id: 'bar', name: 'Bar', quantities: {} }], audit: [{ actorName: 'Forged', at: '2000-01-01' }] }];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  let history = await f.actions.getStockCountHistory('group', 'c');
  assert.equal(history.length, 1);
  assert.equal(history[0].actorId, 'admin'); assert.equal(history[0].actorName, 'admin'); assert.equal(history[0].action, 'Started');
  assert.ok(Date.parse(history[0].at) > Date.now() - 60000);
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.counts[0].audit, undefined, 'history is fetched separately from autosave snapshots');
  const bad = structuredClone(snapshot); bad.data.counts[0].status = 'Complete';
  await assert.rejects(f.actions.saveCellarSnapshot(bad, snapshot.revision, 'group'), /Check every included item/);
  const lib = f.load('@/lib/cellar-count-progress');
  snapshot.data.counts[0] = lib.recordCountQuantity(snapshot.data.counts[0], 'bar', 'gin', .5);
  snapshot.data.counts[0].audit = [];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  history = await f.actions.getStockCountHistory('group', 'c');
  assert.equal(history.length, 2);
  const delta = history[1].changes[0];
  assert.equal(delta.after, .5); assert.equal(delta.checkedAfter, true); assert.equal(delta.checkedBefore, false);
  assert.match(delta.product, /Gin/);
  // Another actual staff member edits and is identified independently of takenBy.
  await f.db.insert(f.schema.cellarMembership).values({ id: 'counter', userId: 'staff', groupId: 'group', role: 'Stock Taker', siteIds: ['pub'] });
  f.as('staff');
  snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.data.counts[0] = lib.recordCountQuantity(snapshot.data.counts[0], 'bar', 'gin', .1);
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  history = await f.actions.getStockCountHistory('group', 'c');
  assert.equal(history.at(-1).actorId, 'staff'); assert.equal(history.at(-1).changes[0].before, .5); assert.equal(history.at(-1).changes[0].after, .1);
  snapshot = await f.actions.getCellarSnapshot('group');
  const stripped = structuredClone(snapshot); delete stripped.data.counts[0].progress;
  await assert.rejects(f.actions.saveCellarSnapshot(stripped, snapshot.revision, 'group'), /counting progress/);
  const reviewed = reviewedTestCount(f, snapshot.data.counts[0]);
  const stale = structuredClone(snapshot); stale.data.counts[0] = { ...reviewed, status: 'Complete', quantities: { gin: .2 }, locations: [{ id: 'bar', name: 'Bar', quantities: { gin: .2 } }] };
  await assert.rejects(f.actions.saveCellarSnapshot(stale, snapshot.revision, 'group'), /review the final count/);
  snapshot.data.counts[0] = { ...reviewed, status: 'Complete' }; snapshot.data.products[0].stock.pub = .1;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  history = await f.actions.getStockCountHistory('group', 'c');
  assert.equal(history.at(-1).action, 'Completed');
  assert.equal(history.at(-1).actorId, 'staff');
  snapshot = await f.actions.getCellarSnapshot('group');
  const correction = structuredClone(snapshot); correction.data.counts[0].quantities.gin = 100;
  await assert.rejects(f.actions.saveCellarSnapshot(correction, snapshot.revision, 'group'), /read only/);
  f.as('admin'); snapshot = await f.actions.getCellarSnapshot('group');
  const revision = snapshot.revision;
  snapshot.data.threshold += 1; // non-count change must not duplicate history
  await f.actions.saveCellarSnapshot(snapshot, revision, 'group');
  assert.equal((await f.actions.getStockCountHistory('group', 'c')).length, history.length);
  await f.db.insert(f.schema.cellarMembership).values({ id: 'historyViewer', userId: 'wrongEmail', groupId: 'group', role: 'Bar Supervisor', siteIds: ['pub'] });
  f.as('wrongEmail'); await assert.rejects(f.actions.getStockCountHistory('group', 'c'), /view stocktake history/);
  f.as('otherAdmin'); await assert.rejects(f.actions.getStockCountHistory('group', 'c'), /access/);
  f.as('staff'); await assert.rejects(f.actions.getStockCountHistory('group', 'foreign'), /assigned pubs/);
  f.as('admin'); const all = await f.actions.getCellarSnapshot('group'); assert.equal(all.data.products[0].stock.privatePub, 9);
}));

test('unchecked quantities are not printed or compared as zero and completed legacy reports retain values', () => withFixture(async f => {
  const product = { id: 'gin', name: 'Gin', pack: '700ml', category: 'Spirits', unit: 'each', supplierId: 'supplier' };
  const current = { id: 'c', siteId: 'pub', date: '2026-11-18', status: 'In progress', type: 'Full', takenBy: 'Staff', quantities: { gin: 0 }, expected: { gin: 4 }, progress: {}, locations: [{ id: 'bar', name: 'Bar', quantities: {} }] };
  const previous = { ...current, id: 'old', status: 'Complete', progress: undefined, quantities: { gin: 4 } };
  const compare = f.load('@/lib/cellar-count-comparison').compareStockCounts(current, previous);
  assert.equal(compare[0].current, null); assert.equal(compare[0].previous, 4); assert.equal(compare[0].difference, null);
  const pdf = f.load('@/lib/cellar-count-pdf').createStockCountPdf({ count: current, products: [product], suppliers: [{ id: 'supplier', name: 'Supplier' }], siteName: 'Pub', blank: false }).output();
  assert.match(pdf, /Bar: Not checked/);
  const checked = reviewedTestCount(f, current);
  const checkedPdf = f.load('@/lib/cellar-count-pdf').createStockCountPdf({ count: checked, products: [product], suppliers: [{ id: 'supplier', name: 'Supplier' }], siteName: 'Pub', blank: false }).output();
  assert.match(checkedPdf, /Bar: 0/);
}));

test('mobile shortcuts skip checked sizes, focus the correct input and preserve independent draught counts', () => withFixture(async f => {
  const products = [
    { id: 'small', name: 'Ale', pack: '9 gallon cask', category: 'Draught', unit: 'cask', supplierId: 's', stock: { pub: 0 }, cost: 10, par: 0 },
    { id: 'large', name: 'Ale', pack: '18 gallon cask', category: 'Draught', unit: 'cask', supplierId: 's', stock: { pub: 0 }, cost: 20, par: 0 },
  ];
  const count = { id: 'c', date: '2026-11-18', siteId: 'pub', status: 'In progress', type: 'Full', takenBy: 'Staff', quantities: { small: 0, large: 0 }, expected: {}, progress: { total: ['small'] } };
  const states = new Map(); let index, effects = [], scrolled, focused;
  const Group = Symbol('Group');
  const View = component('StockTakeView', {
    react: { useState: initial => { const n = index++; if (!states.has(n)) states.set(n, initial); return [states.get(n), value => states.set(n, value)]; }, useEffect: fn => effects.push(fn) },
    '@/lib/cellar-count-range': f.load('@/lib/cellar-count-range'),
    '@/lib/cellar-count-progress': f.load('@/lib/cellar-count-progress'),
    '@/lib/cellar-count-locations': f.load('@/lib/cellar-count-locations'),
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-unlisted-count': f.load('@/lib/cellar-unlisted-count'),
    '@/lib/cellar-count-sections': f.load('@/lib/cellar-count-sections'),
    '@/lib/cellar-product-sizes': f.load('@/lib/cellar-product-sizes'),
    '@/lib/cellar-draught-types': f.load('@/lib/cellar-draught-types'),
    '@/lib/cellar-draught-count': f.load('@/lib/cellar-draught-count'),
    '@/components/cellar-book/StockCountSizeGroup': { __esModule: true, default: Group },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, money: String },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [{ id: 'pub', name: 'Pub' }], products, suppliers: [{ id: 's', name: 'Supplier', sites: ['pub'] }], counts: [count] }, siteId: 'pub', role: 'Stock Taker', canDo: () => true, allowedSiteIds: ['pub'] }) },
  });
  const render = () => { index = 0; effects = []; return View(); };
  const oldFrame = global.requestAnimationFrame, oldDocument = global.document;
  global.requestAnimationFrame = fn => fn();
  global.document = { getElementById: id => ({ scrollIntoView: () => { scrolled = id; }, querySelector: () => ({ focus: () => { focused = id; } }) }) };
  try {
    const tree = render();
    nodes(tree).find(n => n.props?.children === 'Next unchecked item').props.onClick();
    const next = render(); effects.forEach(fn => fn());
    assert.equal(scrolled, 'count-product-large'); assert.equal(focused, 'count-product-large');
    const group = nodes(next).find(n => n.type === Group);
    assert.equal(group.props.focusedId, 'large');
    const Size = component('StockCountSizeGroup', { '@/lib/cellar-data': f.load('@/lib/cellar-data') });
    let chosen;
    Size({ ...group.props, children: product => { chosen = product.id; return null; } });
    assert.equal(chosen, 'large', 'next item reveals a previously hidden size');
    assert.deepEqual(count.quantities, { small: 0, large: 0 }, 'navigation never changes quantities');
    assert.deepEqual(count.progress, { total: ['small'] }, 'navigation never marks items checked');
  } finally { global.requestAnimationFrame = oldFrame; global.document = oldDocument; }
}));

test('saved-history panel fetches server events and exports original and new values without inventing old events', async () => {
  let states = new Map(), index, effects, csv, fail = false, requests = [];
  const events = [{ id: 'e', actorId: 'staff', actorName: 'Alex', at: '2026-11-18T15:30:00.000Z', action: 'Updated', removed: [], restored: [], areasChanged: false, changes: [{ productId: 'gin', product: 'Gin · 700ml', unit: 'each', area: 'Bar', before: .5, after: .1, checkedBefore: true, checkedAfter: true }] }];
  const View = component('StockCountHistory', {
    react: { useState: initial => { const n = index++; if (!states.has(n)) states.set(n, initial); return [states.get(n), value => states.set(n, value)]; }, useEffect: fn => effects.push(fn) },
    '@/app/cellar-actions': { getStockCountHistory: async (...args) => { requests.push(args); if (fail) throw Error('Access denied'); return events; } },
    '@/lib/cellar-utils': { formatQuantity: String, downloadCsv: (...args) => { csv = args; } },
  });
  const render = () => { index = 0; effects = []; return View({ groupId: 'group', countId: 'c', saveStatus: 'saved' }); };
  assert.match(JSON.stringify(render()), /Loading saved history/);
  effects.forEach(fn => fn()); await new Promise(resolve => setImmediate(resolve));
  let tree = render();
  assert.deepEqual(requests, [['group', 'c']]);
  assert.match(JSON.stringify(tree), /Alex/); assert.match(JSON.stringify(tree), /UTC/);
  const exportButton = nodes(tree).find(n => n.props?.children === 'Export history CSV');
  assert.equal(exportButton.props.disabled, false); exportButton.props.onClick();
  assert.equal(csv[1][1][5], .5); assert.equal(csv[1][1][6], .1);
  fail = true; effects.forEach(fn => fn()); await new Promise(resolve => setImmediate(resolve));
  tree = render();
  assert.match(JSON.stringify(tree), /Access denied/);
  assert.equal(nodes(tree).find(n => n.props?.children === 'Export history CSV').props.disabled, true);
});

function cocktailWastageData(f) {
  const data = f.load('@/lib/cellar-data').createEmptyState();
  data.sites = [{ id: 'pub', name: 'Pub' }, { id: 'privatePub', name: 'Private' }];
  data.suppliers = [{ id: 'supplier', name: 'Supplier', sites: ['pub', 'privatePub'], categories: ['Spirits', 'Soft Drinks'] }];
  data.products = [
    { id: 'vodka', name: 'Vodka', category: 'Spirits', unit: 'each', pack: '700ml', containerMl: 700, cost: 14, par: 3, stock: { pub: 10, privatePub: 20 }, opening: {}, supplierId: 'supplier' },
    { id: 'mixer', name: 'Postmix', category: 'Soft Drinks', unit: 'litre', pack: '1 litre', postMixWaterParts: 5, cost: 6, par: 3, stock: { pub: 10, privatePub: 20 }, opening: {}, supplierId: 'supplier' },
    { id: 'mix', recipeId: 'recipe', name: 'Cocktail Mix', category: 'Cocktail mixes', unit: 'ml', pack: '700ml premix', cost: 14, par: 0, stock: {}, opening: {}, supplierId: '__house-made__' },
  ];
  data.cocktailRecipes = [{ id: 'recipe', name: 'Cocktail Mix', premixIngredients: [{ productId: 'vodka', quantityMl: 700 }], premixYieldMl: 700, measureMl: 100, cocktailsPerMeasure: 2, servingIngredients: [{ productId: 'mixer', quantityMl: 150 }], premixStockMlBySite: { pub: 1000, privatePub: 2000 }, batches: [], serves: [] }];
  return data;
}
function recipeWaste(id = 'w', productId = 'mix', quantity = 1) {
  return { id, productId, quantity, unit: 'pour', siteId: 'pub', date: '2026-11-18', itemName: 'Cocktail Mix', recordedBy: 'Forged', notes: '' };
}

test('full cocktail wastage consumes 100ml prepared premix plus both cocktails’ mixers, not raw batch ingredients twice', () => withFixture(async f => {
  const data = cocktailWastageData(f);
  const lib = f.load('@/lib/cellar-recipe-wastage');
  const result = lib.applyRecipeWastage(data, [recipeWaste()]);
  assert.equal('error' in result, false);
  assert.equal(result.data.cocktailRecipes[0].premixStockMlBySite.pub, 900);
  assert.equal(result.data.cocktailRecipes[0].premixStockMlBySite.privatePub, 2000);
  assert.equal(result.data.products[0].stock.pub, 10, 'raw vodka was deducted when making the batch, never again');
  assert.equal(result.data.products[1].stock.pub, 9.95, '300ml finished postmix uses 50ml syrup');
  assert.equal(result.data.products[1].stock.privatePub, 20);
  assert.equal(result.records[0].recipeWastage.premixMl, 100);
  assert.equal(result.records[0].recipeWastage.mixers[0].quantityMl, 300);
  assert.ok(Math.abs(result.records[0].recipeWastage.estimatedCost - 2.3) < 1e-9);
  assert.match(result.records[0].notes, /100 ml premix.*300 ml Postmix/);
  assert.equal(data.cocktailRecipes[0].premixStockMlBySite.pub, 1000, 'source state not mutated');
  const multiple = lib.applyRecipeWastage(data, [recipeWaste('w1'), recipeWaste('w2', 'mix', 2)]);
  assert.equal(multiple.data.cocktailRecipes[0].premixStockMlBySite.pub, 700);
  assert.equal(multiple.data.products[1].stock.pub, 9.85);
  for (const quantity of [0, -1, .5, Infinity, NaN]) assert.equal('error' in lib.applyRecipeWastage(data, [recipeWaste('bad', 'mix', quantity)]), true);
  const noPremix = structuredClone(data); noPremix.cocktailRecipes[0].premixStockMlBySite.pub = 0;
  assert.equal('error' in lib.applyRecipeWastage(noPremix, [recipeWaste()]), true);
  const noMixer = structuredClone(data); noMixer.products[1].stock.pub = 0;
  assert.equal('error' in lib.applyRecipeWastage(noMixer, [recipeWaste()]), true);
}));

test('mystery shots explicitly permit no mixer and deduct only their configured premix measure', () => withFixture(async f => {
  const data = cocktailWastageData(f), lib = f.load('@/lib/cellar-recipe-wastage');
  const shot = { ...data.cocktailRecipes[0], kind: 'shot', name: 'Mystery shot', measureMl: 25, cocktailsPerMeasure: 1, servingIngredients: [] };
  assert.equal(lib.validCocktailRecipe(shot, data.products), true);
  assert.equal(lib.validCocktailRecipe({ ...shot, kind: 'cocktail' }, data.products), false);
  assert.equal(lib.validCocktailRecipe({ ...shot, servingIngredients: [{ productId: 'mixer', quantityMl: 10 }] }, data.products), false);
  data.cocktailRecipes = [shot];
  const result = lib.applyRecipeWastage(data, [recipeWaste('shot', 'mix', 4)]);
  assert.equal(result.data.cocktailRecipes[0].premixStockMlBySite.pub, 900);
  assert.equal(result.records[0].recipeWastage.premixMl, 100);
  assert.deepEqual(result.records[0].recipeWastage.mixers, []);
  assert.equal(result.data.products[1].stock.pub, 10);
  assert.match(result.records[0].notes, /no mixer/);
}));

test('bar staff recipe wastage saves stock and record atomically; forgery, cross-pub access and re-deduction are refused', () => withFixture(async f => {
  const data = cocktailWastageData(f);
  const payload = f.workspace.emptyCellarPayload(); payload.data = data;
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarMembership).values({ id: 'barstaff', userId: 'staff', groupId: 'group', role: 'Bar Staff', siteIds: ['pub'] });
  f.as('staff');
  const lib = f.load('@/lib/cellar-recipe-wastage');
  let snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].cost, 0, 'bar staff cannot see supplier prices');
  const applied = lib.applyRecipeWastage(snapshot.data, [recipeWaste()]);
  const missingStock = structuredClone(snapshot); missingStock.operations.wastage = applied.records;
  await assert.rejects(f.actions.saveCellarSnapshot(missingStock, snapshot.revision, 'group'), /premix stock deduction/);
  const forged = { ...snapshot, data: applied.data, operations: { ...snapshot.operations, wastage: structuredClone(applied.records) } };
  forged.operations.wastage[0].recipeWastage.premixMl = 50;
  await assert.rejects(f.actions.saveCellarSnapshot(forged, snapshot.revision, 'group'), /exact premix and mixer/);
  const valid = { ...snapshot, data: applied.data, operations: { ...snapshot.operations, wastage: applied.records } };
  await f.actions.saveCellarSnapshot(valid, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.cocktailRecipes[0].premixStockMlBySite.pub, 900);
  assert.equal(snapshot.data.products[1].stock.pub, 9.95);
  assert.equal(snapshot.operations.wastage[0].recordedBy, 'staff');
  assert.equal(snapshot.operations.wastage[0].recipeWastage.estimatedCost, 0, 'saved costs stay private');
  const altered = structuredClone(snapshot); altered.operations.wastage[0].quantity = 2;
  await assert.rejects(f.actions.saveCellarSnapshot(altered, snapshot.revision, 'group'), /cannot be edited/);
  const stock = structuredClone(snapshot); stock.data.products[0].stock.pub = 0;
  await assert.rejects(f.actions.saveCellarSnapshot(stock, snapshot.revision, 'group'), /only through configured recipe wastage/);
  const clean = structuredClone(snapshot); clean.operations.cleaning = [{ id: 'clean', siteId: 'pub' }];
  await assert.rejects(f.actions.saveCellarSnapshot(clean, snapshot.revision, 'group'), /not line cleaning/);
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.cocktailRecipes[0].premixStockMlBySite.pub, 900, 'saving an existing entry never deducts twice');
  const foreign = structuredClone(snapshot); foreign.operations.wastage.push({ ...recipeWaste('foreign'), siteId: 'privatePub' });
  await assert.rejects(f.actions.saveCellarSnapshot(foreign, snapshot.revision, 'group'), /assigned pub/);
  f.as('admin'); const all = await f.actions.getCellarSnapshot('group');
  assert.ok(Math.abs(all.operations.wastage[0].recipeWastage.estimatedCost - 2.3) < 1e-9);
  assert.equal(all.data.cocktailRecipes[0].premixStockMlBySite.privatePub, 2000);
  f.as('otherAdmin'); await assert.rejects(f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group'), /access/);
}));

test('all site managers can set only assigned pub pars without catalogue, price, stocktake or approval permissions', () => withFixture(async f => {
  const data = cocktailWastageData(f), payload = f.workspace.emptyCellarPayload(); payload.data = data;
  payload.rolePermissionOverrides = { 'Site Manager': { edit: false, 'manage-products': false, 'view-prices': false, 'stock-take': false, approve: false } };
  payload.data.products[0].parBySite = { pub: 2, privatePub: 12 };
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarMembership).values({ id: 'manager', userId: 'staff', groupId: 'group', role: 'Site Manager', siteIds: ['pub'] });
  f.as('staff'); let snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].cost, 0);
  snapshot.data.products[0].parBySite.pub = 5;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].parBySite.pub, 5);
  const shared = structuredClone(snapshot); shared.data.products[0].par = 100;
  await assert.rejects(f.actions.saveCellarSnapshot(shared, snapshot.revision, 'group'), /Manage products/);
  const stock = structuredClone(snapshot); stock.data.products[0].opening.pub = 100;
  await assert.rejects(f.actions.saveCellarSnapshot(stock, snapshot.revision, 'group'), /opening stock/);
  const invalid = structuredClone(snapshot); invalid.data.products[0].parBySite.pub = -1;
  await assert.rejects(f.actions.saveCellarSnapshot(invalid, snapshot.revision, 'group'), /non-negative/);
  delete snapshot.data.products[0].parBySite.pub;
  snapshot.data.products[0].parBySite.privatePub = 999; // outside scope is never merged
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  f.as('admin'); const all = await f.actions.getCellarSnapshot('group');
  assert.equal(all.data.products[0].parBySite.pub, undefined);
  assert.equal(all.data.products[0].parBySite.privatePub, 12);
  assert.equal(all.data.products[0].par, 3);
  assert.equal(all.data.products[0].stock.pub, 10);
}));

test('bar-staff invitations retain explicit admin approval and least-privilege wastage access', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  assert.equal(lib.roles.includes('Bar Staff'), true);
  assert.equal(lib.can('Bar Staff', 'record-wastage'), true);
  assert.equal(lib.can('Bar Staff', 'record-wastage', { 'Bar Staff': { 'record-wastage': false } }), false);
  for (const action of lib.permissionActions.filter(action => action !== 'record-wastage')) assert.equal(lib.can('Bar Staff', action), false);
  await f.db.update(f.schema.cellarInvite).set({ role: 'Bar Staff' }).where(eq(f.schema.cellarInvite.id, 'invite'));
  f.as('staff'); assert.equal((await f.actions.acceptCellarInvite(f.token)).status, 'pending');
  assert.equal(await f.workspace.getCellarMembership('staff'), null);
  f.as('admin'); const [request] = await f.actions.listCellarJoinRequests('group');
  await f.actions.reviewCellarJoinRequest('group', request.id, true);
  f.as('staff'); const member = await f.workspace.getCellarMembership('staff');
  assert.equal(member.role, 'Bar Staff'); assert.deepEqual(member.siteIds, ['pub']);
  await assert.rejects(f.actions.createCellarInvite({ name: 'Other', email: 'other@example.test', role: 'Group Admin', sites: ['pub'] }, 'group'), /Only a Group Admin/);
  const snapshot = await f.actions.getCellarSnapshot('group');
  assert.deepEqual(snapshot.data.sites.map(site => site.id), ['pub']);
}));

test('manager par UI saves blank as default and zero as an explicit pub target', () => withFixture(async f => {
  let role = 'Site Manager', query = '', saved;
  const data = cocktailWastageData(f);
  const View = component('SiteParLevels', {
    react: { useState: () => [query, value => { query = value; }] },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, role, siteId: 'pub', allowedSiteIds: ['pub'], updateSitePar: (...args) => { saved = args; return true; } }) },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    sonner: { toast: { success: () => {}, error: () => {} } },
  });
  let tree = View();
  const Entry = nodes(tree).find(n => typeof n.type === 'function' && n.props?.product?.id === 'vodka');
  assert.ok(Entry);
  const entryTree = Entry.type(Entry.props);
  const input = nodes(entryTree).find(n => n.props?.id === 'own-par-pub-vodka');
  input.props.onChange({ target: { value: '' } });
  nodes(Entry.type(Entry.props)).find(n => n.props?.children === 'Save par').props.onClick();
  assert.deepEqual(saved, ['vodka', 'pub', null]);
  input.props.onChange({ target: { value: '0' } });
  nodes(Entry.type(Entry.props)).find(n => n.props?.children === 'Save par').props.onClick();
  assert.deepEqual(saved, ['vodka', 'pub', 0]);
  role = 'Bar Staff'; assert.equal(View(), null);
}));

test('provider records prepared-drink wastage with matching stock updates and allows narrow manager par updates', () => withFixture(async f => {
  let data = cocktailWastageData(f), operations = { wastage: [], cleaning: [] }, role = 'Bar Staff';
  const Provider = component('CellarBookProvider', {
    react: { createContext: () => ({ Provider: 'Provider' }), useState: initial => [initial, next => { if (initial === data) data = typeof next === 'function' ? next(data) : next; if (initial === operations) operations = typeof next === 'function' ? next(operations) : next; }], useMemo: fn => fn(), useRef: current => ({ current }), useCallback: fn => fn, useEffect: () => {} },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-recipe-wastage': f.load('@/lib/cellar-recipe-wastage'),
    '@/lib/cellar-wastage-products': f.load('@/lib/cellar-wastage-products'),
    '@/lib/cellar-product-access': f.load('@/lib/cellar-product-access'),
  });
  const api = () => Provider({ snapshot: { data, operations, reviewDrafts: [], role, allowedSiteIds: ['pub'], memberName: 'Actual staff', memberId: 'member', revision: 1, groupId: 'group', rolePermissionOverrides: {} }, children: null }).props.value;
  assert.equal(api().recordWastage([recipeWaste()]), null);
  assert.equal(data.cocktailRecipes[0].premixStockMlBySite.pub, 900);
  assert.equal(data.products[1].stock.pub, 9.95);
  assert.equal(operations.wastage[0].recordedBy, 'Actual staff');
  assert.equal(api().updateSitePar('vodka', 'pub', 4), false);
  assert.equal(api().recordCocktailBatch('recipe', 'pub'), false, 'bar staff cannot use wastage access to manufacture stock');
  data.suppliers.forEach(supplier => { supplier.sites = ['privatePub']; });
  data.sites[0].stockCountExcludedProductIds = ['vodka'];
  const catalogueWaste = { id: 'catalogue-waste', productId: 'vodka', siteId: 'pub', date: '2026-11-18', itemName: 'Vodka', unit: 'ml', quantity: 25, recordedBy: 'Forged', notes: '' };
  assert.equal(api().recordWastage([catalogueWaste]), null, 'provider accepts active catalogue items outside pub range');
  assert.match(api().recordWastage([{ ...catalogueWaste, id: 'foreign', siteId: 'privatePub' }]), /assigned pub/);
  assert.match(api().recordWastage([{ ...catalogueWaste, id: 'missing', productId: 'missing' }]), /assigned pub/);
  data.suppliers.forEach(supplier => { supplier.sites = ['pub', 'privatePub']; });
  data.sites[0].stockCountExcludedProductIds = [];
  role = 'Site Manager';
  assert.equal(api().updateSitePar('vodka', 'privatePub', 8), false);
  assert.equal(api().updateSitePar('vodka', 'pub', 0), true);
  assert.equal(data.products[0].parBySite.pub, 0);
  assert.equal(data.products[0].par, 3);
  assert.equal(api().updateSitePar('vodka', 'pub', null), true);
  assert.equal(data.products[0].parBySite.pub, undefined);
}));

test('mystery-shot editor saves an explicit premix-only recipe with no placeholder mixer', () => withFixture(async f => {
  const data = cocktailWastageData(f);
  let states = new Map(), index, saved;
  const View = component('CocktailRecipesView', {
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => ({}) },
    react: { useState: initial => { const n = index++; if (!states.has(n)) states.set(n, initial); return [states.get(n), value => states.set(n, typeof value === 'function' ? value(states.get(n)) : value)]; }, useMemo: fn => fn() },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-cocktail-portions': f.load('@/lib/cellar-cocktail-portions'),
    '@/lib/cellar-utils': { formatQuantity: String, money: String, siteName: String },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, role: 'Group Admin', siteId: 'pub', allowedSiteIds: ['pub'], canDo: () => true, ready: true, saveCocktailRecipe: value => { saved = value; return true; } }) },
    sonner: { toast: { success: () => {}, error: () => {} } },
  });
  const render = () => { index = 0; return View(); };
  let tree = render();
  // The Select is labelled by its trigger; choose the premix-only type.
  const kindSelect = nodes(tree).find(n => typeof n.props?.onValueChange === 'function' && nodes(n).some(child => child.props?.id === 'recipe-kind'));
  kindSelect.props.onValueChange('shot');
  tree = render();
  assert.match(JSON.stringify(tree), /Premix-only shot/);
  const edit = nodes(tree).find(n => n.props?.['aria-label'] === 'Edit Cocktail Mix');
  edit.props.onClick();
  tree = render();
  nodes(tree).find(n => typeof n.props?.onValueChange === 'function' && nodes(n).some(child => child.props?.id === 'recipe-kind')).props.onValueChange('shot');
  tree = render();
  nodes(tree).find(n => [n.props?.children].flat().some(value => value === 'Save changes')).props.onClick();
  assert.equal(saved.kind, 'shot');
  assert.equal(saved.measureMl, 25); assert.equal(saved.cocktailsPerMeasure, 1);
  assert.deepEqual(saved.servingIngredients, []);
  assert.equal(saved.premixIngredients[0].productId, 'vodka');
}));

test('wastage form offers saved mixes as full pours, previews premix and mixers, and submits through the stock-aware provider', () => withFixture(async f => {
  const data = cocktailWastageData(f);
  let index, submitted;
  const form = { date: '2026-11-18', siteId: 'pub', lines: [{ productId: 'mix', quantity: '1', unit: '' }], recordedBy: '', notes: 'Dropped deal' };
  const View = component('WastageView', {
    '@/lib/cellar-draught-setup': f.load('@/lib/cellar-draught-setup'),
    '@/lib/cellar-wastage-format': f.load('@/lib/cellar-wastage-format'),
    react: { useState: initial => { const n = index++; return [n === 2 ? '2026-11-18' : n === 9 ? form : initial, () => {}]; }, useEffect: () => {}, useMemo: fn => fn() },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-recipe-wastage': f.load('@/lib/cellar-recipe-wastage'),
    '@/lib/cellar-wastage-products': f.load('@/lib/cellar-wastage-products'),
    '@/lib/cellar-soft-drink-wastage': f.load('@/lib/cellar-soft-drink-wastage'),
    '@/lib/cellar-draught-wastage': f.load('@/lib/cellar-draught-wastage'),
    '@/lib/cellar-draught-wastage-groups': f.load('@/lib/cellar-draught-wastage-groups'),
    '@/lib/cellar-wastage-products': f.load('@/lib/cellar-wastage-products'),
    '@/lib/cellar-wastage-transfers': f.load('@/lib/cellar-wastage-transfers'),
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, siteName: id => id, money: String },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => ({}) },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, role: 'Bar Staff', siteId: 'pub', allowedSiteIds: ['pub'], canDo: action => action === 'record-wastage', ready: true, memberName: 'Alex', operations: { wastage: [], cleaning: [] }, recordWastage: records => { submitted = records; return null; } }) },
    sonner: { toast: { success: () => {}, error: () => {} } },
  });
  index = 0; const tree = View();
  assert.match(JSON.stringify(tree), /100 ml premix.*300 ml Postmix/);
  assert.match(JSON.stringify(tree), /Full pours \/ deals wasted/);
  assert.equal(nodes(tree).find(n => n.props?.id === 'wastage-by').props.readOnly, true);
  nodes(tree).find(n => n.props?.children === 'Save all wastage').props.onClick();
  assert.equal(submitted[0].quantity, 1); assert.equal(submitted[0].unit, 'pour'); assert.equal(submitted[0].productId, 'mix');
  assert.equal(submitted[0].recordedBy, 'Alex');
}));

test('responsive shared controls retain scrolling, safe-area limits and touch targets for portrait and short landscape', () => {
  const postcss = nativeRequire('postcss');
  const css = postcss.parse(fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8'));
  const rule = (selector, media) => {
    let found;
    css.walkRules(r => { if (r.selector.split(',').map(s => s.trim()).includes(selector) && (media ? r.parent.type === 'atrule' && r.parent.params === media : r.parent.type !== 'atrule')) found = Object.fromEntries(r.nodes.filter(n => n.type === 'decl').map(n => [n.prop, n.value])); });
    return found;
  };
  const touch = '(max-width: 767px), (pointer: coarse)';
  assert.equal(rule('[data-slot="input"]', touch)['font-size'], '16px');
  assert.equal(rule('[data-slot="input"]', touch)['min-height'], '44px');
  assert.equal(rule('[data-slot="button"]', touch)['white-space'], 'normal');
  assert.equal(rule('.cellar-count-toolbar', '(max-height: 500px)').position, 'static');
  assert.match(rule('[data-slot="dialog-content"]')['max-block-size'], /100dvh.*safe-area-inset/);
  assert.match(rule('[data-slot="select-content"]')['max-inline-size'], /100vw.*safe-area-inset/);
  assert.equal(rule('.cellar-mobile-nav > *')['flex-shrink'], '0');
  const viewport = fs.readFileSync(path.join(root, 'src/app/layout.tsx'), 'utf8');
  assert.match(viewport, /viewportFit: "cover"/);
  assert.doesNotMatch(viewport, /userScalable:\s*false|maximumScale:\s*1/);
});


test('all non-admin roles accept explicit permissions without delegating administration', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  for (const role of lib.roles.filter(role => role !== 'Group Admin')) {
    for (const action of lib.permissionActions) {
      assert.equal(lib.can(role, action, { [role]: { [action]: true } }), action !== 'manage-users', `${role}: ${action} grant`);
      assert.equal(lib.can(role, action, { [role]: { [action]: false } }), false, `${role}: ${action} revoke`);
    }
  }
  assert.equal(lib.can('Bar Supervisor', 'view-team'), false);
  for (const action of lib.permissionActions) assert.equal(lib.can('Group Admin', action, { 'Group Admin': { [action]: false } }), true);
}));

test('role selector enables bar-staff capabilities, keeps admin-only management locked and is read-only for staff', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  let role = 'Group Admin', selectedRole = 'Bar Staff', saved;
  const View = component('SettingsView', {
    react: { useState: initial => initial === 'overview' ? ['roles', () => {}] : [selectedRole, next => { selectedRole = next; }] },
    '@/lib/cellar-data': lib,
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [], suppliers: [], users: [], products: [], documents: [] }, role, groupName: 'Group', allowedSiteIds: [], canDo: action => lib.can(role, action), canForRole: lib.can, setRolePermission: (...args) => { saved = args; }, setThreshold() {} }) },
  });
  const control = (label) => nodes(View()).find(n => n.props?.['aria-label'] === label);
  let grant = control('Run stock takes for Bar Staff');
  assert.equal(grant.props.disabled, false); assert.equal(grant.props.checked, false);
  grant.props.onCheckedChange(true); assert.deepEqual(saved, ['Bar Staff', 'stock-take', true]);
  assert.equal(control('Manage team members for Bar Staff').props.disabled, true);
  const select = nodes(View()).find(n => n.props?.value === selectedRole && n.props?.onValueChange);
  select.props.onValueChange('Bar Supervisor');
  assert.equal(control('View team directory for Bar Supervisor').props.disabled, false);
  role = 'Site Manager'; assert.equal(control('View team directory for Bar Supervisor').props.disabled, true);
  selectedRole = 'Group Admin';
  assert.equal(nodes(View()).some(n => n.props?.['aria-label']?.includes(' for Group Admin')), false);
}));

test('saved bar-staff role grants apply to current membership, revoke immediately and never allow self-escalation', () => withFixture(async f => {
  await f.db.insert(f.schema.cellarMembership).values({ id: 'barstaff', userId: 'staff', groupId: 'group', role: 'Bar Staff', siteIds: ['pub'] });
  f.as('staff');
  let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.rolePermissionOverrides = { 'Bar Staff': { 'view-prices': true, 'record-cleaning': true } };
  await assert.rejects(f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group'), /Only the Group Admin can change role permissions/);
  f.as('admin'); snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.rolePermissionOverrides = { 'Bar Staff': { 'view-team': true, 'view-sites': true, 'record-cleaning': true } };
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  f.as('staff'); snapshot = await f.actions.getCellarSnapshot('group');
  assert.ok(snapshot.data.users.some(person => person.id === 'barstaff'));
  assert.deepEqual(snapshot.allowedSiteIds, ['pub']);
  snapshot.operations.cleaning.push({ id: 'clean', siteId: 'pub', date: '2026-11-18' });
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  await assert.rejects(f.actions.updateCellarMember({ id: 'barstaff', role: 'Group Admin', siteIds: ['pub'] }, 'group'), /Only a Group Admin/);
  f.as('admin'); snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.rolePermissionOverrides['Bar Staff']['record-cleaning'] = false;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  f.as('staff'); snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.operations.cleaning.push({ id: 'denied', siteId: 'pub', date: '2026-11-18' });
  await assert.rejects(f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group'), /not line cleaning/);
  const foreign = await f.actions.getCellarSnapshot('group'); foreign.operations.cleaning.push({ id: 'foreign', siteId: 'privatePub' });
  await f.actions.saveCellarSnapshot(foreign, foreign.revision, 'group');
  f.as('admin'); const all = await f.actions.getCellarSnapshot('group');
  assert.equal(all.operations.cleaning.some(record => record.id === 'foreign'), false);
}));


test('bar-staff stocktake and supplier-price grants use real server checks and can be revoked', () => withFixture(async f => {
  const payload = f.workspace.emptyCellarPayload(); payload.data = cocktailWastageData(f);
  payload.data.counts = [{ id: 'count', siteId: 'pub', date: '2026-11-18', type: 'Full', status: 'In progress', takenBy: 'staff', quantities: { vodka: 1 }, expected: { vodka: 10 } }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarMembership).values({ id: 'barstaff', userId: 'staff', groupId: 'group', role: 'Bar Staff', siteIds: ['pub'] });
  f.as('staff'); let snapshot = await f.actions.getCellarSnapshot('group');
  const changed = structuredClone(snapshot); changed.data.counts[0].quantities.vodka = 2;
  await assert.rejects(f.actions.saveCellarSnapshot(changed, snapshot.revision, 'group'), /record stock takes/);
  assert.equal(snapshot.data.products.find(product => product.id === 'vodka').cost, 0);
  f.as('admin'); snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.rolePermissionOverrides = { 'Bar Staff': { 'stock-take': true, 'view-prices': true } };
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  f.as('staff'); snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products.find(product => product.id === 'vodka').cost, payload.data.products.find(product => product.id === 'vodka').cost);
  snapshot.data.counts[0].quantities.vodka = 2;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  f.as('admin'); snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.counts[0].quantities.vodka, 2);
  snapshot.rolePermissionOverrides = { 'Bar Staff': { 'stock-take': false, 'view-prices': false } };
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  f.as('staff'); snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products.find(product => product.id === 'vodka').cost, 0);
  snapshot.data.counts[0].quantities.vodka = 3;
  await assert.rejects(f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group'), /record stock takes/);
}));

test('wastage sheet transfers filter dates and both permitted pubs, count internal moves once and use canonical stock costs', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-wastage-transfers');
  const product = { id: 'beer', name: 'Beer', pack: '24 x 330ml', cost: 48, unit: 'case' };
  const base = { id: 'out', date: '2026-11-18', productId: 'beer', quantity: 1 / 24, unit: 'case', itemQuantity: 1, itemsPerCase: 24, fromSiteId: 'pub', toSiteId: 'other', transferredBy: 'Alex', notes: 'For event' };
  const input = { transfers: [base, { ...base, id: 'incoming', fromSiteId: 'other', toSiteId: 'pub' }, { ...base, id: 'kitchen', fromSiteId: 'pub', toSiteId: 'pub', toLocation: 'Kitchen', quantity: .5, itemQuantity: 12 }, { ...base, id: 'old', date: '2026-11-17' }, { ...base, id: 'private', fromSiteId: 'unassigned', toSiteId: 'private' }, { ...base, id: 'missing', productId: 'gone' }], products: [product], sites: [{ id: 'pub', name: 'Pub One' }, { id: 'other', name: 'Pub Two' }], allowedSiteIds: ['pub', 'other'], selectedSiteIds: ['pub'], fromDate: '2026-11-18', toDate: '2026-11-18', showPrices: true };
  const before = structuredClone(input);
  const rows = lib.wastageTransferRows(input);
  assert.deepEqual(input, before, 'report must not change stock or transfers');
  assert.equal(rows.length, 4);
  assert.equal(rows.find(row => row.id === 'out').estimatedCost, 2, 'one can is 1/24 case, not one case');
  assert.match(rows.find(row => row.id === 'out').quantityLabel, /1 individual/);
  assert.equal(rows.find(row => row.id === 'kitchen').estimatedCost, 24);
  assert.equal(rows.find(row => row.id === 'kitchen').to, 'Pub One · Kitchen');
  assert.equal(rows.find(row => row.id === 'missing').estimatedCost, null);
  assert.equal(lib.wastageTransferRows({ ...input, selectedSiteIds: ['pub', 'other'] }).length, 4, 'all-pub report deduplicates incoming/outgoing');
  assert.equal(lib.wastageTransferRows({ ...input, selectedSiteIds: ['private'] }).length, 0);
  const privateRows = lib.wastageTransferRows({ ...input, showPrices: false });
  assert.ok(privateRows.every(row => row.estimatedCost === null));
  const csv = lib.wastageTransferCsv(rows, true);
  assert.match(JSON.stringify(csv), /Destination/); assert.match(JSON.stringify(csv), /Kitchen/);
  assert.match(JSON.stringify(csv), /2.00/); assert.match(JSON.stringify(csv), /Unavailable/);
  assert.doesNotMatch(JSON.stringify(lib.wastageTransferCsv(rows, false)), /Estimated|cost|48.00|24.00/);
}));

test('wastage PDF includes separate destination/cost pages, hides prices and paginates long transfer details', () => withFixture(async f => {
  const report = f.load('@/lib/cellar-wastage-report');
  const row = { id: 't', date: '2026-11-18', itemName: 'Beer', quantityLabel: '1 case', from: 'Pub One', to: 'Pub Two Kitchen', transferredBy: 'Alex', notes: 'Event delivery', estimatedCost: 12.34 };
  const options = { rows: [], transfers: [row], fromDate: '2026-11-18', toDate: '2026-11-18', scopeName: 'Our pubs', showPrices: true, estimatedTotal: 0 };
  let pdf = report.createWastageReportPdf(options);
  let output = pdf.output();
  assert.match(output, /Stock transfers/); assert.match(output, /not wastage/);
  assert.match(output, /Destination: Pub Two Kitchen/); assert.match(output, /12.34/);
  assert.match(output, /current catalogue cost/);
  output = report.createWastageReportPdf({ ...options, showPrices: false }).output();
  assert.doesNotMatch(output, /12.34|Estimated cost|Estimated transfer cost/);
  const long = { ...row, notes: 'Detailed movement note '.repeat(500) + 'END OF NOTES' };
  pdf = report.createWastageReportPdf({ ...options, transfers: [long] });
  assert.ok(pdf.getNumberOfPages() > 2);
  assert.match(pdf.output(), /END OF NOTES/);
}));


test('wastage view shows destinations and exports transfer-only sheets without exposing hidden prices', () => withFixture(async f => {
  const data = cocktailWastageData(f);
  data.transfers = [{ id: 't', date: '2026-11-18', productId: 'vodka', quantity: 1, unit: 'bottle', fromSiteId: 'pub', toSiteId: 'pub', toLocation: 'Kitchen', transferredBy: 'Alex', notes: '' }];
  let showPrices = true, index, csv, pdf;
  const View = component('WastageView', {
    '@/lib/cellar-draught-setup': f.load('@/lib/cellar-draught-setup'),
    '@/lib/cellar-wastage-format': f.load('@/lib/cellar-wastage-format'),
    react: { useState: initial => { const n = index++; return [n === 2 ? '2026-11-18' : initial, () => {}]; }, useEffect: () => {}, useMemo: fn => fn() },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-recipe-wastage': f.load('@/lib/cellar-recipe-wastage'),
    '@/lib/cellar-wastage-products': f.load('@/lib/cellar-wastage-products'),
    '@/lib/cellar-soft-drink-wastage': f.load('@/lib/cellar-soft-drink-wastage'),
    '@/lib/cellar-draught-wastage': f.load('@/lib/cellar-draught-wastage'),
    '@/lib/cellar-draught-wastage-groups': f.load('@/lib/cellar-draught-wastage-groups'),
    '@/lib/cellar-wastage-products': f.load('@/lib/cellar-wastage-products'),
    '@/lib/cellar-wastage-transfers': f.load('@/lib/cellar-wastage-transfers'),
    '@/lib/cellar-wastage-report': { downloadWastageReportPdf: options => { pdf = options; } },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, siteName: id => id, money: value => `GBP ${value}`, downloadCsv: (name, rows) => { csv = rows; } },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => ({}) },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, siteId: 'pub', allowedSiteIds: ['pub'], canDo: action => action === 'view-prices' && showPrices, ready: true, memberName: 'Alex', operations: { wastage: [], cleaning: [] } }) },
  });
  const render = () => { index = 0; return View(); };
  let tree = render();
  const section = nodes(tree).find(n => n.props?.['aria-label'] === 'Stock transfers on wastage sheet');
  assert.match(JSON.stringify(section), /Kitchen/); assert.match(JSON.stringify(section), /Estimated cost/);
  const exports = nodes(tree).filter(n => n.props?.onClick && [n.props?.children].flat().some(child => child === ' CSV' || child === ' PDF'));
  assert.equal(exports.length, 2);
  for (const button of exports) { assert.equal(button.props.disabled, false); button.props.onClick(); }
  assert.equal(pdf.rows.length, 0); assert.equal(pdf.transfers.length, 1); assert.equal(pdf.estimatedTotal, 0);
  assert.match(JSON.stringify(csv), /Kitchen/);
  showPrices = false; tree = render();
  assert.doesNotMatch(JSON.stringify(nodes(tree).find(n => n.props?.['aria-label'] === 'Stock transfers on wastage sheet')), /Estimated cost|Estimated transfer cost/);
}));


async function transferFixture(f) {
  const payload = f.workspace.emptyCellarPayload();
  payload.data.sites = [{ id: 'pub', name: 'Sender' }, { id: 'privatePub', name: 'Receiver' }];
  payload.data.products = [{ id: 'beer', name: 'Beer', category: 'Bottled Beer', pack: '24 x 330ml', unit: 'case', bottlesPerCase: 24, stock: { pub: 2, privatePub: 3 }, opening: { pub: 2, privatePub: 3 }, supplierId: 'supplier', cost: 48, par: 0 }];
  payload.data.suppliers = [{ id: 'supplier', name: 'Supplier', sites: ['pub'], categories: ['Bottled Beer'], spend: 0 }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarMembership).values([{ id: 'sender', userId: 'staff', groupId: 'group', role: 'Site Manager', siteIds: ['pub'] }, { id: 'receiver', userId: 'wrongEmail', groupId: 'group', role: 'Site Manager', siteIds: ['privatePub'] }]);
  return f.load('@/app/cellar-transfer-actions');
}
const transferInput = (requestId = '11111111-1111-4111-8111-111111111111') => ({ requestId, fromSiteId: 'pub', toSiteId: 'privatePub', productId: 'beer', quantity: 1 / 24, itemQuantity: 1, date: '2026-11-18', notes: 'Send one can' });

test('record-only dispatch preserves sender stock, receiving-only staff see and accept exactly once, with server attribution and no other-pub stock access', () => withFixture(async f => {
  const transfers = await transferFixture(f);
  f.as('staff');
  const destinations = await transfers.listTransferDestinations('group');
  assert.deepEqual(destinations.map(site => site.name), ['Sender', 'Receiver']);
  assert.ok(destinations.every(site => !('stock' in site) && !('manager' in site)));
  let sender = await f.actions.getCellarSnapshot('group'); const stale = structuredClone(sender);
  const transfer = await transfers.dispatchCellarTransfer({ ...transferInput(), transferredBy: 'Forged', status: 'Accepted' }, 'group');
  assert.equal(transfer.status, 'Pending'); assert.equal(transfer.transferredBy, 'staff'); assert.equal(transfer.dispatchedById, 'staff');
  await transfers.dispatchCellarTransfer(transferInput(), 'group');
  sender = await f.actions.getCellarSnapshot('group');
  assert.equal(sender.data.products[0].stock.pub, 2); assert.equal(transfer.recordOnly, true);
  assert.equal(sender.data.products[0].stock.privatePub, undefined);
  const conflict = await f.actions.saveCellarSnapshot(stale, stale.revision, 'group'); assert.ok(conflict.conflict);
  await assert.rejects(transfers.receiveCellarTransfer('group', transfer.id, 'Accepted'), /receiving pub/);
  f.as('wrongEmail');
  let receiver = await f.actions.getCellarSnapshot('group');
  assert.equal(receiver.data.transfers[0].id, transfer.id); assert.equal(receiver.data.transfers[0].fromSiteName, 'Sender');
  assert.equal(receiver.data.products[0].stock.privatePub, 3); assert.equal(receiver.data.products[0].stock.pub, undefined);
  assert.deepEqual(receiver.data.sites.map(site => site.id), ['privatePub']);
  assert.equal((await transfers.listPendingCellarTransfers('group'))[0].canReceive, true);
  const forged = structuredClone(receiver); forged.data.transfers[0].status = 'Accepted';
  await assert.rejects(f.actions.saveCellarSnapshot(forged, forged.revision, 'group'), /accepted through/);
  await transfers.receiveCellarTransfer('group', transfer.id, 'Accepted');
  await transfers.receiveCellarTransfer('group', transfer.id, 'Accepted');
  receiver = await f.actions.getCellarSnapshot('group');
  assert.equal(receiver.data.products[0].stock.privatePub, 3);
  assert.equal(receiver.data.transfers[0].receivedBy, 'wrongEmail'); assert.equal(receiver.data.transfers[0].receivedById, 'wrongEmail');
  assert.ok(receiver.data.transfers[0].receivedAt);
  assert.equal((await transfers.listPendingCellarTransfers('group')).length, 0);
  await assert.rejects(transfers.receiveCellarTransfer('group', transfer.id, 'Rejected'), /already completed/);
  // Unrelated saves from one endpoint must preserve the transfer and all other balances.
  await f.actions.saveCellarSnapshot(receiver, receiver.revision, 'group');
  f.as('admin'); const all = await f.actions.getCellarSnapshot('group');
  assert.equal(all.data.products[0].stock.pub, 2);
  assert.equal(all.data.products[0].stock.privatePub, 3);
}));

test('rejecting record-only delivery leaves stock unchanged, concurrent decisions cannot duplicate it, permission/group checks remain enforced', () => withFixture(async f => {
  const transfers = await transferFixture(f); f.as('staff');
  const input = transferInput();
  await transfers.dispatchCellarTransfer(input, 'group');
  await assert.rejects(transfers.dispatchCellarTransfer({ ...input, quantity: 1, itemQuantity: 24 }, 'group'), /reference/);
  const oversized = await transfers.dispatchCellarTransfer({ ...transferInput('22222222-2222-4222-8222-222222222222'), quantity: 10, itemQuantity: 240 }, 'group');
  assert.equal(oversized.recordOnly, true);
  await assert.rejects(transfers.dispatchCellarTransfer({ ...transferInput('22222222-2222-4222-8222-222222222222'), fromSiteId: 'privatePub', toSiteId: 'pub' }, 'group'), /assigned pub/);
  f.as('otherAdmin'); await assert.rejects(transfers.receiveCellarTransfer('group', input.requestId, 'Accepted'), /access/);
  f.as('wrongEmail');
  const outcomes = await Promise.allSettled([transfers.receiveCellarTransfer('group', input.requestId, 'Rejected'), transfers.receiveCellarTransfer('group', input.requestId, 'Accepted')]);
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
  await transfers.receiveCellarTransfer('group', input.requestId, 'Rejected');
  f.as('admin'); let all = await f.actions.getCellarSnapshot('group');
  assert.equal(all.data.products[0].stock.pub, 2); assert.equal(all.data.products[0].stock.privatePub, 3);
  assert.equal(all.data.transfers.find(t => t.id === input.requestId).status, 'Rejected');
  all.rolePermissionOverrides = { 'Site Manager': { 'transfer-stock': false } };
  await f.actions.saveCellarSnapshot(all, all.revision, 'group');
  f.as('staff'); await assert.rejects(transfers.dispatchCellarTransfer(transferInput('33333333-3333-4333-8333-333333333333'), 'group'), /role/);
  await f.db.delete(f.schema.cellarMembership).where(eq(f.schema.cellarMembership.id, 'receiver'));
  f.as('wrongEmail'); await assert.rejects(transfers.receiveCellarTransfer('group', input.requestId, 'Accepted'), /access/);
}));

test('legacy completed transfers stay completed, pending transfers cannot be erased through autosave and stock math follows receipt dates', () => withFixture(async f => {
  const transfers = await transferFixture(f); const lib = f.load('@/lib/cellar-transfer-units');
  const base = { id: 'legacy', date: '2026-11-01', fromSiteId: 'pub', toSiteId: 'privatePub', productId: 'beer', quantity: 1, unit: 'case', transferredBy: 'Earlier staff', notes: '' };
  f.as('admin'); const workspaceRows = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  workspaceRows[0].payload.data.transfers = [base];
  await f.db.update(f.schema.cellarWorkspace).set({ payload: workspaceRows[0].payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await assert.rejects(transfers.receiveCellarTransfer('group', 'legacy', 'Accepted'), /before acceptance/);
  await transfers.dispatchCellarTransfer(transferInput(), 'group');
  let all = await f.actions.getCellarSnapshot('group');
  const before = all.data.products[0].stock.privatePub;
  const erased = structuredClone(all); erased.data.transfers = [];
  await assert.rejects(f.actions.saveCellarSnapshot(erased, erased.revision, 'group'), /accepted through/);
  const removed = structuredClone(all); removed.data.sites = removed.data.sites.filter(site => site.id !== 'privatePub');
  await assert.rejects(f.actions.saveCellarSnapshot(removed, removed.revision, 'group'), /pending transfers/);
  await f.actions.saveCellarSnapshot(all, all.revision, 'group');
  all = await f.actions.getCellarSnapshot('group'); assert.equal(all.data.products[0].stock.privatePub, before);
  assert.deepEqual(lib.transferMovements(base), [{ siteId: 'pub', date: '2026-11-01', quantity: -1 }, { siteId: 'privatePub', date: '2026-11-01', quantity: 1 }]);
  const pending = { ...base, status: 'Pending' };
  assert.equal(lib.transferMovements(pending).length, 1);
  assert.deepEqual(lib.transferMovements({ ...pending, status: 'Accepted', receivedAt: '2026-11-10T12:00:00Z' })[1], { siteId: 'privatePub', date: '2026-11-10', quantity: 1 });
  assert.deepEqual(lib.transferMovements({ ...pending, status: 'Rejected', receivedAt: '2026-11-10T12:00:00Z' })[1], { siteId: 'pub', date: '2026-11-10', quantity: 1 });
  assert.deepEqual(lib.transferMovements({ ...pending, toSiteId: 'pub' }), []);
}));


test('receiving panel confirms acceptance, blocks unsaved edits, refreshes stock and does not claim failed receipts', async () => {
  const previousWindow = globalThis.window; globalThis.window = { confirm: () => true };
  try {
    let states = [], index, calls = [], saveStatus = 'saved', fail = false;
    const row = { id: 't', status: 'Pending', date: '2026-11-18', productName: 'Beer', quantity: 1, unit: 'case', fromSiteId: 'sender', fromSiteName: 'Sender', toSiteId: 'pub', toSiteName: 'Receiver', transferredBy: 'Alex', notes: '', canReceive: true };
    const View = component('PendingTransfersPanel', {
      react: { useState: initial => { const i = index++; if (!(i in states)) states[i] = i === 0 ? [row] : initial; return [states[i], next => { states[i] = typeof next === 'function' ? next(states[i]) : next; }]; }, useEffect: () => {} },
      '@/lib/cellar-utils': { formatQuantity: String },
      '@/lib/cellar-transfer-units': { transferDisplay: row => row },
      '@/app/cellar-transfer-actions': { receiveCellarTransfer: async (...args) => { calls.push(args); if (fail) throw Error('Receipt denied'); } },
      '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ groupId: 'group', siteId: 'pub', allowedSiteIds: ['pub'], saveStatus, refreshWorkspace: async () => { calls.push('refresh'); } }) },
    });
    const render = () => { index = 0; return View(); };
    let tree = render(); assert.match(JSON.stringify(tree), /Receiver/);
    await nodes(tree).find(n => n.props?.children === 'Accept delivery').props.onClick();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, [['group', 't', 'Accepted'], 'refresh']);
    saveStatus = 'saving'; calls = []; tree = render();
    const blocked = nodes(tree).find(n => n.props?.children === 'Accept delivery'); assert.equal(blocked.props.disabled, true);
    blocked.props.onClick(); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(calls, []);
    saveStatus = 'saved'; fail = true; tree = render();
    nodes(tree).find(n => n.props?.children === 'Reject delivery').props.onClick(); await new Promise(resolve => setImmediate(resolve));
    assert.match(JSON.stringify(render()), /Receipt denied/); assert.equal(calls.includes('refresh'), false);
  } finally { globalThis.window = previousWindow; }
});

test('stock refresh rebases a committed transfer without dropping unrelated unsaved workspace edits', () => withFixture(async f => {
  const data = f.workspace.emptyCellarPayload().data; data.threshold = 5;
  data.sites = [{ id: 'pub' }, { id: 'other' }];
  data.products = [{ id: 'beer', name: 'Beer', stock: { pub: 2, other: 0 }, opening: {}, cost: 10 }];
  const snapshot = { data, operations: { wastage: [], cleaning: [] }, reviewDrafts: [], role: 'Group Admin', allowedSiteIds: ['pub', 'other'], rolePermissionOverrides: {}, memberName: 'Admin', revision: 1, groupId: 'group' };
  const remote = structuredClone(snapshot); remote.revision = 2; remote.data.products[0].stock.pub = 1;
  remote.data.transfers = [{ id: 't', status: 'Pending', fromSiteId: 'pub', toSiteId: 'other', productId: 'beer', quantity: 1 }];
  let hooks = [], index;
  const Provider = component('CellarBookProvider', {
    react: { createContext: () => ({ Provider: 'Provider' }), useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial; return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }]; }, useRef: initial => { const i = index++; return hooks[i] ??= { current: initial }; }, useMemo: fn => fn(), useCallback: fn => fn, useEffect: () => {} },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-merge': f.load('@/lib/cellar-merge'),
    '@/app/cellar-actions': { getCellarSnapshot: async () => remote },
  });
  const render = () => { index = 0; return Provider({ snapshot, children: null }).props.value; };
  render().setThreshold(15);
  await render().refreshWorkspace();
  const api = render();
  assert.equal(api.data.threshold, 15); assert.equal(api.data.products[0].stock.pub, 1);
  assert.equal(api.data.transfers[0].status, 'Pending'); assert.equal(api.saveStatus, 'saving');
}));

test('sender-only transfer dialog loads a names-only destination directory, dispatches pending and refreshes without local destination credit', () => withFixture(async f => {
  let hooks = [], index, effects = [], dispatched, refreshed = false, local = false;
  const source = { id: 'pub', name: 'Sender' }, destination = { id: 'privatePub', name: 'Receiver' };
  const product = { id: 'beer', name: 'Beer', category: 'Bottled Beer', pack: '24 x 330ml', unit: 'case', bottlesPerCase: 24, stock: { pub: 0 } };
  const Dialog = component('SiteTransferDialog', {
    react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial; return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }]; }, useEffect: fn => { effects.push(fn); } },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-transfer-units': f.load('@/lib/cellar-transfer-units'),
    '@/lib/cellar-utils': { formatQuantity: String },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => ({}) },
    '@/app/cellar-transfer-actions': { listTransferDestinations: async () => [source, destination], dispatchCellarTransferBatch: async (input, groupId) => { dispatched = { input, groupId }; return input.items.map(item => ({ ...input, ...item, id: item.requestId, status: 'Pending', unit: 'case of 24' })); } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ groupId: 'group', saveStatus: 'saved', addStockTransfer: () => { local = true; }, refreshWorkspace: async () => { refreshed = true; } }) },
    sonner: { toast: { success() {}, error() {} } },
  });
  const render = () => { index = 0; return Dialog({ sites: [source], products: [product], defaultFromSiteId: 'pub', onClose() {} }); };
  let tree = render(); const cleanup = effects[0](); await new Promise(resolve => setImmediate(resolve));
  tree = render(); assert.match(JSON.stringify(tree), /Receiver/);
  const select = (id) => nodes(tree).find(n => typeof n.props?.onValueChange === 'function' && nodes(n).some(c => c.props?.id === id));
  select('transfer-to').props.onValueChange('privatePub'); tree = render();
  select('transfer-product').props.onValueChange('beer'); tree = render();
  nodes(tree).find(n => n.props?.id === 'transfer-quantity').props.onChange({ target: { value: '1' } }); tree = render();
  assert.doesNotMatch(JSON.stringify(tree), /Receiving balance after transfer/);
  const submit = nodes(tree).find(n => n.props?.children === 'Dispatch for acceptance'); assert.equal(submit.props.disabled, false); submit.props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(dispatched.groupId, 'group'); assert.equal(dispatched.input.toSiteId, 'privatePub'); assert.equal(dispatched.input.items[0].quantity, 1 / 24);
  assert.equal(local, false); assert.equal(refreshed, true); assert.match(JSON.stringify(render()), /Awaiting acceptance/);
  assert.equal(product.stock.privatePub, undefined); cleanup();
}));

test('manager open snapshot stays stale until refreshed; then all staff wastage at assigned pubs is visible without other-pub access', () => withFixture(async f => {
  const payload = f.workspace.emptyCellarPayload(); payload.data = cocktailWastageData(f);
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarMembership).values([{ id: 'bar', userId: 'staff', groupId: 'group', role: 'Bar Staff', siteIds: ['pub'] }, { id: 'manager', userId: 'wrongEmail', groupId: 'group', role: 'Site Manager', siteIds: ['pub'] }]);
  f.as('wrongEmail'); const openSnapshot = await f.actions.getCellarSnapshot('group');
  const entry = { id: 'staff-waste', date: '2026-11-18', siteId: 'pub', productId: 'vodka', itemName: 'Vodka', quantity: 25, unit: 'ml', recordedBy: 'Fake', notes: 'Spill' };
  f.as('staff'); let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.operations.wastage.push(entry); await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  assert.equal(openSnapshot.operations.wastage.length, 0, 'reproduces an open manager tab missing a staff save');
  f.as('admin'); snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.operations.wastage.push({ ...entry, id: 'private', siteId: 'privatePub' });
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  let hooks = [], index;
  f.as('wrongEmail');
  const Provider = component('CellarBookProvider', {
    react: { createContext: () => ({ Provider: 'Provider' }), useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial; return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }]; }, useRef: initial => { const i = index++; return hooks[i] ??= { current: initial }; }, useMemo: fn => fn(), useCallback: fn => fn, useEffect: () => {} },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'), '@/lib/cellar-merge': f.load('@/lib/cellar-merge'),
    '@/app/cellar-actions': { getCellarSnapshot: groupId => f.actions.getCellarSnapshot(groupId) },
  });
  const render = () => { index = 0; return Provider({ snapshot: openSnapshot, children: null }).props.value; };
  assert.equal(render().operations.wastage.length, 0);
  await render().refreshWorkspace();
  assert.deepEqual(render().operations.wastage.map(row => row.id), ['staff-waste']);
  assert.equal(render().operations.wastage[0].recordedBy, 'staff', 'actual staff identity is shared, not the reading manager');
  assert.deepEqual(render().allowedSiteIds, ['pub']);
  assert.equal(render().saveStatus, 'saved');
}));

test('wastage sync polls and refreshes on focus, pauses unsaved/hidden tabs, exposes failures and cleans up', async () => {
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  let hooks = [], index, effects = [], timers = new Map(), intervals = new Map(), listeners = {}, docs = {}, calls = 0, retried = false, fail = false, resolveRefresh;
  let saveStatus = 'saved';
  globalThis.window = { setTimeout: fn => { timers.set(1, fn); return 1; }, clearTimeout: id => timers.delete(id), setInterval: (fn, delay) => { assert.equal(delay, 15000); intervals.set(2, fn); return 2; }, clearInterval: id => intervals.delete(id), addEventListener: (key, fn) => { listeners[key] = fn; }, removeEventListener: key => { delete listeners[key]; } };
  globalThis.document = { visibilityState: 'visible', addEventListener: (key, fn) => { docs[key] = fn; }, removeEventListener: key => { delete docs[key]; } };
  try {
    const Panel = component('WastageSyncPanel', {
      react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], next => { hooks[i] = next; }]; }, useRef: initial => { const i = index++; return hooks[i] ??= { current: initial }; }, useCallback: fn => fn, useEffect: fn => { effects.push(fn); } },
      '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ saveStatus, retrySave: () => { retried = true; }, refreshWorkspace: async () => { calls++; if (fail) throw Error('Offline'); if (resolveRefresh) await new Promise(resolve => { resolveRefresh = resolve; }); } }) },
    });
    const render = () => { index = 0; effects = []; return Panel(); };
    render(); let cleanup = effects[0](); timers.get(1)(); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 1);
    intervals.get(2)(); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 2);
    listeners.focus(); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 3);
    globalThis.document.visibilityState = 'hidden'; intervals.get(2)(); assert.equal(calls, 3);
    globalThis.document.visibilityState = 'visible'; docs.visibilitychange(); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 4);
    assert.match(JSON.stringify(render()), /Last checked at/);
    cleanup(); assert.equal(intervals.size, 0); assert.equal(Object.keys(listeners).length, 0); assert.equal(Object.keys(docs).length, 0);
    saveStatus = 'saving'; let tree = render(); cleanup = effects[0](); timers.get(1)(); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 4);
    assert.equal(nodes(tree).find(n => n.props?.children === 'Refresh wastage').props.disabled, true); cleanup();
    saveStatus = 'error'; tree = render(); nodes(tree).find(n => n.props?.children === 'Retry saving changes').props.onClick(); assert.equal(retried, true);
    assert.match(JSON.stringify(tree), /Other staff cannot see them yet/);
    saveStatus = 'saved'; fail = true; tree = render(); nodes(tree).find(n => n.props?.children === 'Refresh wastage').props.onClick(); await new Promise(resolve => setImmediate(resolve));
    assert.match(JSON.stringify(render()), /Offline/); assert.match(JSON.stringify(render()), /Existing records and local edits have been kept/);
    fail = false; resolveRefresh = true; tree = render(); nodes(tree).find(n => n.props?.children === 'Refresh wastage').props.onClick(); const before = calls;
    nodes(tree).find(n => n.props?.children === 'Refresh wastage').props.onClick(); assert.equal(calls, before, 'overlapping refresh is ignored'); resolveRefresh(); await new Promise(resolve => setImmediate(resolve));
  } finally { globalThis.window = oldWindow; globalThis.document = oldDocument; }
});

function cellarOnlyCount() {
  return { id: 'cellar-count', date: '2026-11-18', siteId: 'pub', type: 'Full', status: 'In progress', takenBy: 'Staff', quantities: { keg: 0, gin: 0, wine: 0, soft: 0 }, expected: { keg: 2, gin: 2, wine: 2, soft: 2 }, locations: [{ id: 'cellar', name: 'Cellar', quantities: {} }, { id: 'bar', name: 'Bar', quantities: {} }], progress: {}, cellarAreaId: 'cellar', cellarOnlyProductIds: ['keg'] };
}

test('cellar-only draught skips Bar checks but spirits, wine and soft drinks require both; disallowed inputs cannot change totals', () => withFixture(async f => {
  const progress = f.load('@/lib/cellar-count-progress'), areas = f.load('@/lib/cellar-count-locations');
  let count = cellarOnlyCount();
  assert.equal(progress.uncheckedCountCells(count).length, 7);
  assert.equal(progress.uncheckedCountCells(count).some(cell => cell.productId === 'keg' && cell.areaId === 'bar'), false);
  assert.deepEqual(progress.recordCountQuantity(count, 'bar', 'keg', 10), count);
  assert.deepEqual(progress.markCountChecked(count, 'bar', 'keg', true), count);
  count = progress.recordCountQuantity(count, 'cellar', 'keg', 1.5);
  assert.equal(progress.productChecked(count, 'keg'), true);
  for (const id of ['gin', 'wine', 'soft']) {
    count = progress.recordCountQuantity(count, 'cellar', id, 1);
    assert.equal(progress.productChecked(count, id), false);
    count = progress.recordCountQuantity(count, 'bar', id, .5);
    assert.equal(count.quantities[id], 1.5);
  }
  assert.equal(progress.uncheckedCountCells(count).length, 0);
  count.completionReview = progress.countReviewKey(count); count.largeVarianceAcknowledgement = progress.countReviewKey(count); assert.equal(progress.canCompleteReviewedCount(count), true);
  const forged = structuredClone(count); forged.locations[1].quantities.keg = 1;
  assert.equal(areas.validCountLocations(forged, count), false);
  assert.equal(areas.validCountLocationRules({ ...count, cellarOnlyProductIds: [] }, count, []), false);
  const products = Object.keys(count.quantities).map(id => ({ id, category: id === 'keg' ? 'Draught' : 'Spirits' }));
  assert.equal(areas.validCountLocationRules(count, undefined, products), true);
  assert.equal(areas.validCountLocationRules({ ...count, cellarOnlyProductIds: ['gin'] }, undefined, products), false);
  const legacy = { ...count }; delete legacy.cellarAreaId; delete legacy.cellarOnlyProductIds;
  assert.equal(areas.countLocationApplies(legacy, 'keg', 'bar'), true, 'historical sheets unchanged');
}));

test('stocktake location selector hides all draught suppliers/sizes from Bar while preserving spirits, wine and soft drink rows and exports', () => withFixture(async f => {
  const count = cellarOnlyCount();
  const products = [{ id: 'keg', name: 'Lager', category: 'Draught', supplierId: 'brew', pack: '11 gallon keg', unit: 'keg' }, { id: 'gin', name: 'Gin', category: 'Spirits', supplierId: 'drinks', pack: '700ml', unit: 'each' }, { id: 'wine', name: 'Wine', category: 'Wine', supplierId: 'drinks', pack: '750ml', unit: 'bottle' }, { id: 'soft', name: 'Juice', category: 'Soft Drinks', supplierId: 'drinks', pack: '1 litre', unit: 'each' }].map(p => ({ ...p, cost: 1, par: 1, stock: { pub: 2 }, opening: {} }));
  const Group = Symbol('SizeGroup'); let index, area = 'bar', csv;
  const mocks = Object.fromEntries(['cellar-count-range','cellar-count-progress','cellar-count-locations','cellar-unlisted-count','cellar-count-sections','cellar-product-sizes','cellar-draught-types','cellar-draught-count','cellar-data'].map(name => [`@/lib/${name}`, f.load(`@/lib/${name}`)]));
  const View = component('StockTakeView', {
    ...mocks, react: { useState: initial => [index++ === 1 ? { countId: count.id, id: area } : initial, () => {}], useEffect() {}, useMemo: fn => fn() },
    '@/components/cellar-book/StockCountSizeGroup': { __esModule: true, default: Group },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, money: String, downloadCsv: (name, rows) => { csv = rows; } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { products, sites: [{ id: 'pub' }], suppliers: [{ id: 'brew', name: 'Draught supplier' }, { id: 'drinks', name: 'Drinks supplier' }], counts: [count] }, siteId: 'pub', role: 'Group Admin', allowedSiteIds: ['pub'], canDo: () => true }) },
  });
  const render = () => { index = 0; return View(); };
  let tree = render();
  assert.deepEqual(nodes(tree).filter(n => n.type === Group).flatMap(n => n.props.products.map(p => p.id)).sort(), ['gin','soft','wine']);
  assert.equal(nodes(tree).some(n => n.props?.['aria-label'] === 'Draught supplier stock count'), false);
  nodes(tree).find(n => [n.props?.children].flat().some(c => typeof c === 'string' && c.trim() === 'Export CSV')).props.onClick();
  assert.equal(csv.find(row => row[1] === 'Lager')?.at(-1), 'Not applicable');
  area = 'cellar'; tree = render(); assert.equal(nodes(tree).filter(n => n.type === Group).flatMap(n => n.props.products).length, 4);
  const pdf = f.load('@/lib/cellar-count-pdf').createStockCountPdf({ count, products, suppliers: [], siteName: 'Pub', blank: true }).output();
  assert.match(pdf, /Not applicable/);
}));

test('server persists cellar-only count, refuses rule removal and draught Bar quantities, and completes without a Bar draught check', () => withFixture(async f => {
  f.as('admin'); let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.data.products = [{ id: 'keg', name: 'Lager', category: 'Draught', supplierId: 'supplier', pack: '11 gallon keg', unit: 'keg', cost: 50, stock: { pub: 2 }, opening: {}, par: 1 }];
  snapshot.data.suppliers = [{ id: 'supplier', name: 'Brewery', sites: ['pub'], categories: ['Draught'], spend: 0 }];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  let count = cellarOnlyCount(); count.quantities = { keg: 0 }; count.expected = { keg: 2 };
  snapshot.data.counts = [count]; await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  const stripped = structuredClone(snapshot); delete stripped.data.counts[0].cellarOnlyProductIds; delete stripped.data.counts[0].cellarAreaId;
  await assert.rejects(f.actions.saveCellarSnapshot(stripped, stripped.revision, 'group'), /cellar-only/);
  const bad = structuredClone(snapshot); bad.data.counts[0].locations[1].quantities.keg = 1; bad.data.counts[0].quantities.keg = 1;
  await assert.rejects(f.actions.saveCellarSnapshot(bad, bad.revision, 'group'), /location/);
  const progress = f.load('@/lib/cellar-count-progress');
  count = progress.recordCountQuantity(snapshot.data.counts[0], 'cellar', 'keg', 1.5);
  count.completionReview = progress.countReviewKey(count); count.largeVarianceAcknowledgement = progress.countReviewKey(count); count.status = 'Complete';
  snapshot.data.counts = [count]; snapshot.data.products[0].stock.pub = 1.5;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].stock.pub, 1.5); assert.equal(snapshot.data.counts[0].status, 'Complete');
}));

test('unlisted draught retains cellar-only eligibility on registration; other categories keep both areas', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-unlisted-count'), areas = f.load('@/lib/cellar-count-locations');
  let count = cellarOnlyCount();
  count.unlistedItems = [{ id: 'found', name: 'New keg', pack: '11 gallon keg', unit: 'keg', category: 'Draught', quantities: { cellar: 1.25 } }];
  const product = { id: 'new-keg', name: 'New keg', pack: '11 gallon keg', unit: 'keg', category: 'Draught', supplierId: 's', cost: 50, stock: {} };
  const resolved = lib.resolveUnlistedItem(count, 'found', product);
  assert.deepEqual(resolved.cellarOnlyProductIds, ['keg','new-keg']);
  assert.equal(resolved.locations[1].quantities['new-keg'], undefined);
  assert.equal(resolved.locations[0].quantities['new-keg'], 1.25);
  assert.equal(areas.validCountLocationRules(resolved, count, [product]), true);
  assert.equal(lib.validUnlistedItems(resolved, count, true, [product]), true);
  const forged = structuredClone(count); forged.unlistedItems[0].quantities.bar = 1;
  assert.equal(lib.validUnlistedItems(forged, count, true, [product]), false);
  assert.equal(lib.resolveUnlistedItem(forged, 'found', product), null);
}));

test('retention uses calendar month boundaries, retains unfinished/unknown dates and never changes balances or other record types', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-retention');
  assert.equal(lib.calendarMonthsAgo(new Date('2028-02-29T12:00:00Z'), 12), '2027-02-28');
  assert.equal(lib.calendarMonthsAgo(new Date('2026-04-30T12:00:00Z'), 2), '2026-02-28');
  const payload = f.workspace.emptyCellarPayload();
  const base = { status: 'Complete', date: '2020-01-01', quantities: {}, expected: {} };
  payload.data.counts = [{ ...base, id: 'expired', completedAt: '2025-11-17T12:00:00Z' }, { ...base, id: 'boundary', completedAt: '2025-11-18T12:00:00Z' }, { ...base, id: 'audit', audit: [{ action: 'Completed', at: '2026-01-01T00:00:00Z' }] }, { ...base, id: 'old-no-timestamp' }, { ...base, id: 'unfinished', status: 'In progress' }, { ...base, id: 'bad-date', date: 'unknown' }];
  payload.operations.wastage = [{ id: 'old', date: '2026-09-17' }, { id: 'boundary', date: '2026-09-18' }, { id: 'new', date: '2026-11-18' }, { id: 'bad-date', date: 'unknown' }];
  payload.data.products = [{ id: 'beer', stock: { pub: 25 } }];
  payload.operations.cleaning = [{ id: 'clean', date: '2020-01-01' }];
  const before = structuredClone(payload);
  const retained = lib.applyCellarRetention(payload, new Date('2026-11-18T12:00:00Z'));
  assert.deepEqual(payload, before, 'pure calculation never mutates source');
  assert.equal(retained.changed, true);
  assert.deepEqual(retained.payload.data.counts.map(c => c.id), ['boundary','audit','unfinished','bad-date']);
  assert.deepEqual(retained.payload.operations.wastage.map(c => c.id), ['boundary','new','bad-date']);
  assert.deepEqual(retained.payload.data.products, before.data.products);
  assert.deepEqual(retained.payload.operations.cleaning, before.operations.cleaning);
}));

test('authenticated access clears expired saved history without stock reversal, stale tabs cannot resurrect it and organisations remain isolated', () => withFixture(async f => {
  const payload = f.workspace.emptyCellarPayload(); payload.data = cocktailWastageData(f);
  payload.data.counts = [{ id: 'old-count', date: '2020-01-01', status: 'Complete', siteId: 'pub', type: 'Full', takenBy: 'Old staff', quantities: { vodka: 2 }, expected: { vodka: 3 } }];
  const waste = { id: 'old-waste', date: '2020-01-01', siteId: 'pub', productId: 'vodka', itemName: 'Vodka', quantity: 25, unit: 'ml', notes: '', recordedBy: 'Staff' };
  payload.operations.wastage = [waste];
  const originalStock = structuredClone(payload.data.products);
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarWorkspace).values({ groupId: 'other', payload });
  const stale = structuredClone(payload);
  f.as('staff'); await assert.rejects(f.actions.getCellarSnapshot('group'), /Set up/);
  let rows = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group')); assert.equal(rows[0].payload.operations.wastage.length, 1);
  f.as('admin'); let snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.counts.length, 0); assert.equal(snapshot.operations.wastage.length, 0);
  assert.deepEqual(snapshot.data.products.map(product => ({ id: product.id, stock: product.stock, opening: product.opening })), originalStock.map(product => ({ id: product.id, stock: product.stock, opening: product.opening })));
  const result = await f.actions.saveCellarSnapshot(stale, 1, 'group'); assert.ok(result.conflict);
  await assert.rejects(f.actions.saveCellarSnapshot({ ...snapshot, operations: { ...snapshot.operations, wastage: [waste] } }, snapshot.revision, 'group'), /outside the retention/);
  snapshot = await f.actions.getCellarSnapshot('group'); assert.equal(snapshot.operations.wastage.length, 0);
  rows = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'other'));
  assert.equal(rows[0].payload.operations.wastage.length, 1, 'inactive other org waits for its own authenticated access');
}));

test('large variances complete only with explicit exact-review acknowledgement, and server owns completion time', () => withFixture(async f => {
  f.as('admin'); const payload = f.workspace.emptyCellarPayload();
  payload.data.sites = [{ id: 'pub', name: 'Pub' }];
  payload.data.products = [{ id: 'gin', name: 'Gin', category: 'Spirits', supplierId: 's', unit: 'each', pack: '700ml', cost: 10, stock: { pub: 1000 }, opening: {}, par: 1 }];
  payload.data.suppliers = [{ id: 's', name: 'Supplier', sites: ['pub'], categories: ['Spirits'] }];
  payload.data.counts = [{ id: 'big', siteId: 'pub', date: '2020-01-01', type: 'Full', status: 'In progress', takenBy: 'Admin', quantities: { gin: 0 }, expected: { gin: 1000 }, progress: { cellar: ['gin'] }, locations: [{ id: 'cellar', name: 'Cellar', quantities: { gin: 0 } }] }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  let snapshot = await f.actions.getCellarSnapshot('group');
  const progress = f.load('@/lib/cellar-count-progress');
  snapshot.data.counts[0].completionReview = progress.countReviewKey(snapshot.data.counts[0]);
  snapshot.data.counts[0].status = 'Complete'; snapshot.data.products[0].stock.pub = 0;
  await assert.rejects(f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group'), /review the final count/);
  snapshot.data.counts[0].largeVarianceAcknowledgement = snapshot.data.counts[0].completionReview;
  snapshot.data.counts[0].completedAt = '2099-01-01T00:00:00Z';
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.counts[0].status, 'Complete'); assert.equal(snapshot.data.products[0].stock.pub, 0);
  assert.notEqual(snapshot.data.counts[0].completedAt, '2099-01-01T00:00:00Z');
  const stamp = snapshot.data.counts[0].completedAt; assert.ok(stamp);
  snapshot.data.counts[0].completedAt = '2099-01-01T00:00:00Z'; snapshot.data.threshold += 1;
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group'); assert.equal(snapshot.data.counts[0].completedAt, stamp);
}));

test('stocktake edits flush on tab hiding, await server save before leaving, and remain retryable after failure', () => withFixture(async f => {
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  const timers = new Map(), win = {}, doc = {}; let timerId = 0;
  globalThis.window = { setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id), addEventListener: (key, fn) => { win[key] = fn; }, removeEventListener: key => { delete win[key]; } };
  globalThis.document = { visibilityState: 'visible', addEventListener: (key, fn) => { doc[key] = fn; }, removeEventListener: key => { delete doc[key]; } };
  try {
    const data = f.workspace.emptyCellarPayload().data;
    data.sites = [{ id: 'pub' }]; data.counts = [{ id: 'count', siteId: 'pub', status: 'In progress', quantities: { gin: 0 }, expected: { gin: 2 } }];
    const snapshot = { data, operations: { wastage: [], cleaning: [] }, reviewDrafts: [], role: 'Group Admin', allowedSiteIds: ['pub'], rolePermissionOverrides: {}, memberName: 'Admin', revision: 1, groupId: 'group' };
    let hooks = [], index, effects = [], cleanups = [], saved, fail = false, release, calls = 0;
    const Provider = component('CellarBookProvider', {
      react: { createContext: () => ({ Provider: 'Provider' }), useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial; return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }]; }, useRef: initial => { const i = index++; return hooks[i] ??= { current: initial }; }, useMemo: fn => fn(), useCallback: fn => fn, useEffect: fn => effects.push(fn) },
      '@/lib/cellar-data': f.load('@/lib/cellar-data'), '@/lib/cellar-merge': f.load('@/lib/cellar-merge'),
      '@/app/cellar-actions': { saveCellarSnapshot: async (payload, revision, groupId) => { calls++; assert.equal(groupId, 'group'); if (release) await new Promise(resolve => { release = resolve; }); if (fail) throw Error('Offline'); saved = structuredClone(payload); return { revision: revision + 1 }; } },
      sonner: { toast: { error() {} } },
    });
    const render = () => { index = 0; effects = []; return Provider({ snapshot, children: null }).props.value; };
    const commit = () => { cleanups.forEach(fn => fn?.()); cleanups = effects.map(fn => fn()); };
    let api = render(); commit();
    api.updateCount({ ...data.counts[0], quantities: { gin: 1.5 } }); api = render(); commit();
    assert.equal(calls, 0, '500ms debounce pending');
    globalThis.document.visibilityState = 'hidden'; doc.visibilitychange();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(saved.data.counts[0].quantities.gin, 1.5, 'switching tabs immediately flushes count');
    api = render(); commit(); assert.equal(api.saveStatus, 'saved');
    api.updateCount({ ...api.data.counts[0], quantities: { gin: 1.75 } }); api = render(); commit();
    release = true; let finished = false;
    const flushing = api.flushSave().then(ok => { finished = true; return ok; });
    await new Promise(resolve => setImmediate(resolve)); assert.equal(finished, false, 'navigation must wait for server');
    release(); release = undefined; assert.equal(await flushing, true);
    api = render(); commit();
    fail = true; api.updateCount({ ...api.data.counts[0], quantities: { gin: 2 } }); api = render(); commit();
    assert.equal(await api.flushSave(), false); api = render(); commit();
    assert.equal(api.saveStatus, 'error'); assert.equal(api.data.counts[0].quantities.gin, 2);
    let prevented = false; win.beforeunload({ preventDefault() { prevented = true; } }); assert.equal(prevented, true);
    fail = false; assert.equal(await api.flushSave(), true);
    assert.equal(saved.data.counts[0].quantities.gin, 2);
    cleanups.forEach(fn => fn?.()); assert.equal(doc.visibilitychange, undefined); assert.equal(win.pagehide, undefined);
  } finally { globalThis.window = oldWindow; globalThis.document = oldDocument; }
}));

test('internal navigation and every sign-out wait for confirmed saves and stay put on failure', async () => {
  const oldWindow = globalThis.window;
  globalThis.window = { location: { href: 'https://example.test/stock-take', origin: 'https://example.test', pathname: '/stock-take', search: '' } };
  try {
    let status = 'saving', ok = true, release, pushed = [], signedOut = 0, errors = 0;
    const Shell = component('CellarBookShell', {
      react: { useState: initial => [initial, () => {}] },
      'next/navigation': { usePathname: () => '/stock-take', useRouter: () => ({ push: path => pushed.push(path), refresh() {} }) },
      '@/lib/auth-client': { signOut: async () => { signedOut++; } },
      '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { sites: [], documents: [], suppliers: [] }, role: 'Group Admin', siteId: 'pub', allowedSiteIds: ['pub'], memberName: 'Admin', memberEmail: '', groupName: 'Group', canDo: () => true, saveStatus: status, flushSave: async () => { if (release) await new Promise(resolve => { release = resolve; }); return ok; } }) },
      sonner: { toast: { error() { errors++; }, info() {} } },
    });
    const outer = Shell({ snapshot: {}, children: 'Count' });
    const Workspace = nodes(outer).find(n => typeof n.type === 'function' && n.type.name === 'WorkspaceFrame');
    assert.ok(Workspace);
    const render = () => Workspace.type(Workspace.props);
    let prevented = 0;
    const event = () => ({ target: { closest: () => ({ hasAttribute: () => false, getAttribute: name => name === 'href' ? '/wastage' : null }) }, preventDefault() { prevented++; }, stopPropagation() {} });
    release = true;
    const pending = render().props.onClickCapture(event()); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(pushed, []);
    release(); release = undefined; await pending; assert.deepEqual(pushed, ['/wastage']); assert.equal(prevented, 1);
    ok = false; pushed = []; await render().props.onClickCapture(event()); assert.deepEqual(pushed, []); assert.equal(errors, 1);
    const buttons = nodes(render()).filter(n => n.props?.['aria-label'] === 'Sign out'); assert.ok(buttons.length >= 2);
    buttons[0].props.onClick(); await new Promise(resolve => setImmediate(resolve)); assert.equal(signedOut, 0);
    ok = true; buttons[0].props.onClick(); await new Promise(resolve => setImmediate(resolve)); assert.equal(signedOut, 1);
    status = 'saved'; pushed = []; await render().props.onClickCapture(event()); assert.deepEqual(pushed, [], 'saved links use native Next navigation');
  } finally { globalThis.window = oldWindow; }
});

test('unfinished stocktake remains saved after leaving and reopening the workspace without completing or changing other-pub stock', () => withFixture(async f => {
  f.as('admin'); let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.data.products = [{ id: 'wine', name: 'Wine', pack: '750ml', category: 'Wine', unit: 'bottle', supplierId: 's', stock: { pub: 5, privatePub: 9 }, opening: {}, cost: 5, par: 1 }];
  snapshot.data.suppliers = [{ id: 's', name: 'Supplier', sites: ['pub'], categories: ['Wine'] }];
  snapshot.data.counts = [{ id: 'unfinished', siteId: 'pub', date: '2026-11-18', type: 'Full', status: 'In progress', takenBy: 'Admin', quantities: { wine: 0 }, expected: { wine: 5 }, locations: [{ id: 'cellar', name: 'Cellar', quantities: {} }, { id: 'bar', name: 'Bar', quantities: {} }], progress: {} }];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group'); snapshot = await f.actions.getCellarSnapshot('group');
  const progress = f.load('@/lib/cellar-count-progress');
  snapshot.data.counts[0] = progress.recordCountQuantity(snapshot.data.counts[0], 'bar', 'wine', 1.25);
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  const reopened = await f.actions.getCellarSnapshot('group');
  assert.equal(reopened.data.counts[0].status, 'In progress');
  assert.equal(reopened.data.counts[0].quantities.wine, 1.25);
  assert.equal(reopened.data.counts[0].locations[1].quantities.wine, 1.25);
  assert.equal(progress.areaChecked(reopened.data.counts[0], 'wine', 'bar'), true);
  assert.deepEqual(reopened.data.products[0].stock, { pub: 5, privatePub: 9 }, 'saving unfinished work is not completing/reconciling stock');
}));

test('explicit spirit types group catalogue and supplier stocktakes without inferring brands or changing units', () => withFixture(async f => {
  const types = f.load('@/lib/cellar-spirit-types'), groups = f.load('@/lib/cellar-draught-types');
  const base = { category: 'Spirits', supplierId: 's', pack: '700ml', unit: 'each', cost: 10, stock: { pub: 2 }, opening: {} };
  const products = types.spiritTypes.map((spiritType, i) => ({ ...base, id: String(i), name: `Spirit ${i}`, spiritType }));
  products.push({ ...base, id: 'legacy', name: 'Gin brand name not classified' });
  const before = structuredClone(products);
  const sections = groups.productSections(products);
  assert.deepEqual(sections.map(section => section.label), [...types.spiritTypes, 'Uncategorised spirits']);
  assert.equal(groups.productCategoryLabel(products[0]), 'Vodka');
  assert.equal(groups.productCategoryLabel(products.at(-1)), 'Uncategorised spirits');
  assert.deepEqual(products, before);
  const counts = f.load('@/lib/cellar-count-sections').countSupplierSections(products, [{ id: 's', name: 'Supplier' }]);
  assert.deepEqual(counts[0].categories.map(section => section.label), sections.map(section => section.label));
  assert.equal(f.load('@/lib/cellar-count-range').matchesCountSearch(products[0], 'vodka'), true);
  const count = { id: 'count', date: '2026-11-18', siteId: 'pub', status: 'In progress', type: 'Full', takenBy: 'Staff', quantities: Object.fromEntries(products.map(p => [p.id, 0])), expected: {}, locations: [{ id: 'cellar', name: 'Cellar', quantities: {} }, { id: 'bar', name: 'Bar', quantities: {} }] };
  const pdf = f.load('@/lib/cellar-count-pdf').createStockCountPdf({ count, products, suppliers: [{ id: 's', name: 'Supplier' }], siteName: 'Pub', blank: true }).output();
  assert.match(pdf, /Supplier \/ Vodka/); assert.match(pdf, /Supplier \/ Gin/); assert.match(pdf, /Uncategorised spirits/);
  assert.equal(f.load('@/lib/cellar-count-locations').countLocationApplies(count, '0', 'bar'), true);
}));

test('spirit subtype saves with the product and server rejects invalid/cross-category labels without balance changes', () => withFixture(async f => {
  f.as('admin'); let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.data.products = [{ id: 'vodka', name: 'Vodka', category: 'Spirits', spiritType: 'Vodka', supplierId: 's', pack: '700ml', containerMl: 700, unit: 'each', cost: 14, par: 1, stock: { pub: 3, privatePub: 5 }, opening: {} }];
  snapshot.data.suppliers = [{ id: 's', name: 'Supplier', sites: ['pub'], categories: ['Spirits'] }];
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].spiritType, 'Vodka');
  const bad = structuredClone(snapshot); bad.data.products[0].spiritType = 'Invented';
  await assert.rejects(f.actions.saveCellarSnapshot(bad, bad.revision, 'group'), /valid spirit type/);
  const cross = structuredClone(snapshot); cross.data.products[0].category = 'Wine';
  await assert.rejects(f.actions.saveCellarSnapshot(cross, cross.revision, 'group'), /valid spirit type/);
  snapshot.data.products[0].spiritType = 'Gin';
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.data.products[0].category, 'Spirits'); assert.equal(snapshot.data.products[0].spiritType, 'Gin');
  assert.deepEqual(snapshot.data.products[0].stock, { pub: 3, privatePub: 5 }); assert.equal(snapshot.data.products[0].unit, 'each');
}));

test('catalogue spirit editor saves explicit subtype and its filter isolates that subtype', () => withFixture(async f => {
  let hooks = [], index, saved;
  const vodka = { id: 'v', name: 'House spirit', category: 'Spirits', spiritType: 'Vodka', supplierId: 's', unit: 'each', pack: '700ml', containerMl: 700, cost: 12, par: 2, stock: { pub: 4 }, opening: {} };
  const gin = { ...vodka, id: 'g', name: 'House gin', spiritType: 'Gin' };
  const mocks = Object.fromEntries(['cellar-data','cellar-draught-types','cellar-spirit-types','cellar-product-sizes','cellar-unlisted-count'].map(name => [`@/lib/${name}`, f.load(`@/lib/${name}`)]));
  const View = component('ProductsView', {
    ...mocks,
    react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }]; }, useMemo: fn => fn() },
    '@/lib/cellar-utils': { formatQuantity: String, money: String, siteName: id => id, supplierName: () => 'Supplier' },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data: { products: [vodka, gin], sites: [{ id: 'pub', name: 'Pub' }], suppliers: [{ id: 's', name: 'Supplier', sites: ['pub'] }], counts: [] }, siteId: 'pub', role: 'Group Admin', allowedSiteIds: ['pub'], canDo: () => true, updateProduct: product => { saved = product; return true; } }) },
    sonner: { toast: { success() {}, error() {} } },
  });
  const render = () => { index = 0; return View(); };
  let tree = render();
  nodes(tree).find(n => n.props?.['aria-label'] === 'Edit House spirit · 700ml').props.onClick(); tree = render();
  const select = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.id === 'product-spirit-type'));
  assert.equal(select.props.value, 'Vodka'); select.props.onValueChange('Rum'); tree = render();
  nodes(tree).find(n => [n.props?.children].flat().some(c => c === 'Save changes')).props.onClick();
  assert.equal(saved.spiritType, 'Rum'); assert.equal(saved.category, 'Spirits'); assert.equal(saved.containerMl, 700); assert.deepEqual(saved.stock, { pub: 4 });
  tree = render();
  const category = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.['aria-label'] === 'Filter product category'));
  category.props.onValueChange('Vodka'); tree = render();
  assert.ok(nodes(tree).some(n => n.props?.['aria-label'] === 'Edit House spirit · 700ml'));
  assert.equal(nodes(tree).some(n => n.props?.['aria-label'] === 'Edit House gin · 700ml'), false);
}));

test('copying a spirit catalogue preserves the chosen type but still resets stock and par', () => withFixture(async f => {
  await catalogueFixture(f); f.as('admin');
  let snapshot = await f.actions.getCellarSnapshot('group');
  snapshot.data.products[0].category = 'Spirits'; snapshot.data.products[0].spiritType = 'Rum';
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  await f.actions.copyCellarCatalogue('group', 'other');
  const copied = await f.actions.getCellarSnapshot('other');
  assert.equal(copied.data.products[0].spiritType, 'Rum'); assert.equal(copied.data.products[0].category, 'Spirits');
  assert.deepEqual(copied.data.products[0].stock, {}); assert.equal(copied.data.products[0].par, 0);
}));

const classificationCsv = (overrides = {}) => {
  const row = { Product: 'House spirit', 'Flavour / variation': '', Category: 'Spirits', 'Pack / format': '', 'Container volume (ml)': '700', Unit: 'each', Supplier: 'Supplier', 'Spirit type': 'Vodka', 'Current cost': '9999', 'Pub stock': '9999', ...overrides };
  const quote = value => `"${String(value).replaceAll('"', '""')}"`;
  return '\ufeff' + Object.keys(row).map(quote).join(',') + '\r\n' + Object.values(row).map(quote).join(',') + '\r\n';
};

test('classification CSV exact matching rejects ambiguity and malformed files, handles quoting and ignores stock and cost columns', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-classification-import');
  const product = { id: 'v', name: 'House spirit', category: 'Spirits', containerMl: 700, unit: 'each', supplierId: 's', stock: { pub: 4 }, cost: 12 };
  const suppliers = [{ id: 's', name: 'Supplier' }];
  const before = structuredClone(product);
  let preview = lib.previewClassifications(classificationCsv(), [product], suppliers);
  assert.equal(preview.changes[0].id, 'v'); assert.equal(preview.changes[0].spiritType, 'Vodka'); assert.equal(preview.issues.length, 0);
  assert.deepEqual(product, before);
  assert.equal(lib.previewClassifications(classificationCsv(), [product, { ...product, id: 'duplicate' }], suppliers).issues.length, 1);
  assert.equal(lib.previewClassifications(classificationCsv({ Supplier: 'Wrong' }), [product], suppliers).issues.length, 1);
  assert.equal(lib.previewClassifications(classificationCsv({ 'Container volume (ml)': '1000' }), [product], suppliers).issues.length, 1);
  assert.equal(lib.previewClassifications(classificationCsv({ 'Spirit type': 'Invented' }), [product], suppliers).issues.length, 1);
  assert.throws(() => lib.previewClassifications('Product,Category\nHouse,Spirits', [product], suppliers), /reviewed classified CSV/);
  assert.throws(() => lib.parseClassificationCsv('"unfinished'), /unfinished/);
  assert.deepEqual(lib.parseClassificationCsv('"a","b"\n"hello, there","line 1\nline ""2"""'), [['a','b'], ['hello, there','line 1\nline "2"']]);
  preview = lib.previewClassifications(classificationCsv({ Product: 'Grenadine', Category: 'Soft Drinks', 'Spirit type': '' }), [{ ...product, id: 'syrup', name: 'Grenadine' }], suppliers);
  assert.equal(preview.changes[0].category, 'Soft Drinks'); assert.equal(preview.changes[0].spiritType, undefined);
}));

test('classification preview/apply locks group admin scope, refuses stale or mismatched previews and never imports balances or prices', () => withFixture(async f => {
  const actions = f.load('@/app/cellar-classification-actions');
  const payload = f.workspace.emptyCellarPayload();
  payload.data.products = [{ id: 'v', name: 'House spirit', category: 'Spirits', containerMl: 700, unit: 'each', pack: '700ml', supplierId: 's', stock: { pub: 4, privatePub: 5 }, opening: { pub: 3 }, cost: 12, par: 2 }];
  payload.data.suppliers = [{ id: 's', name: 'Supplier', sites: ['pub'] }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  const csv = classificationCsv();
  f.as('staff'); await assert.rejects(actions.previewCatalogueClassifications('group', csv), /Group Admin/);
  f.as('otherAdmin'); await assert.rejects(actions.previewCatalogueClassifications('group', csv), /Group Admin/);
  f.as('admin');
  let preview = await actions.previewCatalogueClassifications('group', csv);
  let stored = (await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group')))[0];
  assert.equal(stored.payload.data.products[0].spiritType, undefined, 'preview does not mutate');
  await assert.rejects(actions.applyCatalogueClassifications('group', classificationCsv({ 'Spirit type': 'Gin' }), preview), /changed after preview/);
  await f.db.update(f.schema.cellarWorkspace).set({ revision: stored.revision + 1 }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await assert.rejects(actions.applyCatalogueClassifications('group', csv, preview), /changed after preview/);
  preview = await actions.previewCatalogueClassifications('group', csv);
  const result = await actions.applyCatalogueClassifications('group', csv, preview); assert.equal(result.applied, true);
  stored = (await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group')))[0];
  assert.deepEqual(stored.payload.data.products[0], { ...payload.data.products[0], spiritType: 'Vodka' });
  assert.deepEqual(stored.payload.data.suppliers, payload.data.suppliers);
  const done = await actions.previewCatalogueClassifications('group', csv); assert.equal(done.changes.length, 0); assert.equal(done.unchanged, 1);
  const bad = await actions.previewCatalogueClassifications('group', classificationCsv({ Supplier: 'Wrong' }));
  await assert.rejects(actions.applyCatalogueClassifications('group', classificationCsv({ Supplier: 'Wrong' }), bad), /Resolve all/);
}));

test('classification import UI requires preview and confirmation, applies once and exposes failure without claiming success', async () => {
  let hooks = [], index, role = 'Group Admin', calls = [], failed = false;
  const preview = { changes: [{ id: 'v', name: 'House', supplier: 'Supplier', beforeCategory: 'Spirits', beforeType: 'Uncategorised', category: 'Spirits', spiritType: 'Vodka' }], issues: [], unchanged: 0, skipped: 0, revision: 1, digest: 'digest', applied: false };
  const View = component('ClassificationImport', {
    react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], next => { hooks[i] = next; }]; } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ role, groupId: 'group', groupName: 'Our group', saveStatus: 'saved', flushSave: async () => true, refreshWorkspace: async () => { calls.push('refresh'); } }) },
    '@/app/cellar-classification-actions': { previewCatalogueClassifications: async (groupId, csv) => { calls.push(['preview', groupId, csv]); return preview; }, applyCatalogueClassifications: async (...args) => { calls.push(['apply', ...args]); if (failed) throw Error('Preview is stale'); return { ...preview, applied: true }; } },
  });
  const render = () => { index = 0; return View(); };
  const button = label => nodes(render()).find(n => n.props?.children === label);
  let tree = render();
  nodes(tree).find(n => n.props?.type === 'file').props.onChange({ target: { files: [{ size: 100, text: async () => 'reviewed CSV' }] } });
  await new Promise(resolve => setImmediate(resolve));
  button('Preview classification matches').props.onClick(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(button('Apply reviewed classifications').props.disabled, true);
  nodes(render()).find(n => n.props?.['aria-label'] === 'Confirm classification changes for this organisation').props.onCheckedChange(true);
  button('Apply reviewed classifications').props.onClick(); await new Promise(resolve => setImmediate(resolve));
  assert.ok(calls.some(call => call[0] === 'apply' && call[1] === 'group')); assert.equal(calls.at(-1), 'refresh');
  assert.match(JSON.stringify(render()), /Applied 1 classification changes/);
  hooks = []; calls = []; failed = true; render();
  nodes(render()).find(n => n.props?.type === 'file').props.onChange({ target: { files: [{ size: 100, text: async () => 'reviewed CSV' }] } }); await new Promise(resolve => setImmediate(resolve));
  button('Preview classification matches').props.onClick(); await new Promise(resolve => setImmediate(resolve));
  nodes(render()).find(n => n.props?.['aria-label'] === 'Confirm classification changes for this organisation').props.onCheckedChange(true);
  button('Apply reviewed classifications').props.onClick(); await new Promise(resolve => setImmediate(resolve));
  assert.match(JSON.stringify(render()), /Preview is stale/); assert.doesNotMatch(JSON.stringify(render()), /Applied 1/); assert.equal(calls.includes('refresh'), false);
  role = 'Site Manager'; assert.equal(render(), null);
});

test('ledger global value ordering uses only selected-pub on-hand balances and transfer history is not capped at eight', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-ledger-tools');
  const products = [{ id: 'a', name: 'Alpha wine', category: 'Wine', cost: 10, stock: { pub: 1, other: 100 } }, { id: 'b', name: 'Beta gin', category: 'Spirits', cost: 20, stock: { pub: 4, other: 0 } }, { id: 'c', name: 'Charlie beer', category: 'Draught', cost: 15, stock: { pub: 2, other: 5 } }];
  const before = structuredClone(products);
  assert.deepEqual(lib.sortLedgerProducts(products, ['pub'], 'value-desc', true).map(p => p.id), ['b','c','a']);
  assert.deepEqual(lib.sortLedgerProducts(products, ['pub'], 'value-asc', true).map(p => p.id), ['a','c','b']);
  assert.deepEqual(lib.sortLedgerProducts(products, ['other'], 'value-desc', true).map(p => p.id), ['a','c','b']);
  assert.deepEqual(lib.sortLedgerProducts(products, ['pub'], 'value-desc', false).map(p => p.id), ['a','b','c'], 'hidden prices cannot leak through ranking');
  assert.deepEqual(products, before);
  const base = { date: '2026-11-18', fromSiteId: 'pub', toSiteId: 'other', quantity: 1, productId: 'a', unit: 'bottle', transferredBy: 'Alex', notes: '' };
  const transfers = Array.from({ length: 12 }, (_, i) => ({ ...base, id: String(i), dispatchedAt: `2026-11-18T${String(i).padStart(2, '0')}:00:00Z` }));
  transfers.push({ ...base, id: 'private', fromSiteId: 'foreign', toSiteId: 'private' });
  const history = lib.ledgerTransfers(transfers, ['other']); assert.equal(history.length, 12); assert.equal(history[0].id, '11');
  assert.match(lib.transferDirection({ ...base, status: 'Pending' }, ['other']), /not yet added/);
  assert.match(lib.transferDirection({ ...base, status: 'Accepted' }, ['other']), /added to stock/);
  assert.match(lib.transferDirection(base, ['pub', 'other']), /net zero/);
  assert.match(lib.transferDirection({ ...base, toSiteId: 'pub' }, ['pub']), /Internal/);
}));

test('supplier price comparison normalizes case/bottle/litre/UK keg costs and refuses unknown packaging assumptions', () => withFixture(async f => {
  const { supplierUnitCosts: costs } = f.load('@/lib/cellar-ledger-tools');
  const base = { id: 'p', name: 'Same brand', category: 'Spirits', pack: '700ml', unit: 'each', containerMl: 700, cost: 14 };
  assert.equal(costs(base).costPerContainer, 14); assert.equal(costs(base).costPerLitre, 20);
  const byCase = { ...base, unit: 'case', bottlesPerCase: 6, cost: 84 };
  assert.equal(costs(byCase).costPerContainer, 14); assert.equal(costs(byCase).costPerLitre, 20);
  assert.equal(costs({ ...byCase, unit: 'case of 6', bottlesPerCase: undefined }).costPerLitre, 20);
  assert.equal(costs({ ...base, pack: 'Unknown', containerMl: undefined }).costPerLitre, null);
  assert.equal(costs({ ...base, unit: 'case', pack: 'Unknown', containerMl: undefined }).costPerContainer, null);
  assert.equal(costs({ ...base, category: 'Draught', unit: 'keg', pack: '30L keg', cost: 60 }).costPerLitre, 2);
  assert.ok(Math.abs(costs({ ...base, category: 'Draught', unit: 'keg', pack: '11 gallon keg', cost: 100 }).costPerLitre - 100 / (11 * 4.54609)) < 1e-9);
  const syrup = costs({ ...base, category: 'Soft Drinks', unit: 'litre', cost: 6, postMixWaterParts: 5 });
  assert.equal(syrup.litreBasis, 'syrup'); assert.equal(syrup.costPerLitre, 6); assert.equal(syrup.finishedCostPerLitre, 1); assert.equal(syrup.costPerContainer, null);
  assert.equal(costs({ ...base, cost: NaN }).costPerLitre, null);
}));

test('ledger value sort drives desktop/mobile rows and CSV, with full named source/destination transfer history', () => withFixture(async f => {
  let hooks = [], index, csv, showPrices = true;
  const products = [{ id: 'wine', name: 'Wine', category: 'Wine', cost: 5, stock: { pub: 2 }, opening: {}, pack: '750ml', unit: 'bottle', supplierId: 's', par: 1 }, { id: 'gin', name: 'Gin', category: 'Spirits', cost: 20, stock: { pub: 3 }, opening: {}, pack: '700ml', unit: 'each', supplierId: 's', par: 1 }];
  const data = { products, sites: [{ id: 'pub', name: 'Sending pub' }], suppliers: [{ id: 's', name: 'Supplier', sites: ['pub'] }], counts: [], documents: [], transfers: Array.from({ length: 10 }, (_, i) => ({ id: String(i), productId: 'gin', fromSiteId: 'pub', toSiteId: 'other', fromSiteName: 'Sending pub', toSiteName: 'Receiving pub', toLocation: 'Kitchen', date: '2026-11-18', quantity: 1, unit: 'each', status: 'Pending', transferredBy: 'Alex', notes: '' })) };
  const mocks = Object.fromEntries(['cellar-ledger-tools','cellar-ledger-products','cellar-draught-types','cellar-transfer-units','cellar-data'].map(name => [`@/lib/${name}`, f.load(`@/lib/${name}`)]));
  const View = component('StockLedgerView', { ...mocks,
    react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], next => { hooks[i] = next; }]; }, useEffect() {} },
    '@/lib/cellar-utils': { formatQuantity: String, money: String, dateLabel: String, supplierName: () => 'Supplier', downloadCsv: (file, rows) => { csv = rows; } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, siteId: 'pub', allowedSiteIds: ['pub'], canDo: action => action !== 'view-prices' || showPrices }) },
  });
  const render = () => { index = 0; return View(); };
  let tree = render();
  const sort = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.['aria-label'] === 'Sort ledger items'));
  sort.props.onValueChange('value-desc'); tree = render();
  nodes(tree).find(n => [n.props?.children].flat().some(c => typeof c === 'string' && c.trim() === 'Export CSV')).props.onClick();
  assert.deepEqual(csv.slice(1).map(row => row[0]), ['Gin','Wine']);
  const historyArticles = nodes(tree).filter(n => n.type === 'article' && n.props?.children?.some?.(c => c?.props?.className === 'min-w-0 flex-1'));
  assert.equal(historyArticles.length, 10);
  assert.match(JSON.stringify(tree), /Receiving pub/); assert.match(JSON.stringify(tree), /Kitchen/);
  nodes(tree).find(n => n.props?.children === 'Export transfer history CSV').props.onClick();
  assert.equal(csv.length, 11); assert.equal(csv[1][7], 'Receiving pub'); assert.equal(csv[1][8], 'Kitchen');
  showPrices = false; tree = render();
  assert.equal(nodes(tree).some(n => n.props?.value === 'value-desc'), false);
}));

test('supplier comparison lets staff explicitly choose differently named offers, normalizes bottle/case costs and respects assigned pubs and price visibility', () => withFixture(async f => {
  let hooks = [], index, prices = true;
  const vodka = { id: 'venus', name: 'Absolut Vodka', category: 'Spirits', unit: 'each', containerMl: 700, pack: '700ml', cost: 14, supplierId: 'v' };
  const offer = { ...vodka, id: 'sta', name: 'Absolut', unit: 'case', bottlesPerCase: 6, cost: 78, supplierId: 's' };
  const data = { suppliers: [{ id: 'v', name: 'Venus', sites: ['pub'] }, { id: 's', name: 'St Austell', sites: ['otherPub'] }, { id: 'private', name: 'Private supplier', sites: ['privatePub'] }], products: [vodka, offer, { ...vodka, id: 'foreign', name: 'Private stock', supplierId: 'private' }] };
  const View = component('SupplierCostComparison', {
    react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], next => { hooks[i] = next; }]; } },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'), '@/lib/cellar-ledger-tools': f.load('@/lib/cellar-ledger-tools'),
    '@/lib/cellar-utils': { money: value => `GBP ${value.toFixed(2)}`, formatQuantity: String },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, allowedSiteIds: ['pub', 'otherPub'], canDo: () => prices }) },
  });
  const render = () => { index = 0; return View(); };
  let tree = render(); assert.doesNotMatch(JSON.stringify(tree), /Private stock|Private supplier/);
  const choose = (name, id) => nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.['aria-label'] === name)).props.onValueChange(id);
  choose('First supplier product', 'venus'); tree = render(); choose('Second supplier product', 'sta'); tree = render();
  const text = JSON.stringify(tree);
  assert.match(text, /GBP 14.00/); assert.match(text, /GBP 13.00/); assert.match(text, /GBP 20.00/); assert.match(text, /St Austell is lower/);
  assert.match(text, /same item/);
  prices = false; assert.equal(render(), null);
}));

test('ledger refresh fetches shared transfers on entry, interval and focus, pauses while saving and reports failed refresh', async () => {
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  let timer, interval, listener, effects = [], hooks = [], index, calls = 0, status = 'saved', fail = false;
  globalThis.window = { setTimeout: fn => { timer = fn; return 1; }, setInterval: (fn, delay) => { assert.equal(delay, 15000); interval = fn; return 2; }, clearTimeout() {}, clearInterval() { interval = undefined; }, addEventListener: (_, fn) => { listener = fn; }, removeEventListener() { listener = undefined; } };
  globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  try {
    const View = component('LedgerRefresh', {
      react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = initial; return [hooks[i], next => { hooks[i] = next; }]; }, useRef: initial => { const i = index++; return hooks[i] ??= { current: initial }; }, useEffect: fn => effects.push(fn), useCallback: fn => fn },
      '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ saveStatus: status, refreshWorkspace: async () => { calls++; if (fail) throw Error('Offline'); } }) },
    });
    const render = () => { index = 0; effects = []; return View(); };
    render(); let cleanup = effects[0](); timer(); await new Promise(resolve => setImmediate(resolve));
    interval(); await new Promise(resolve => setImmediate(resolve)); listener(); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 3);
    assert.match(JSON.stringify(render()), /last checked/);
    globalThis.document.visibilityState = 'hidden'; interval(); assert.equal(calls, 3); cleanup();
    status = 'saving'; render(); cleanup = effects[0](); timer(); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 3); cleanup();
    status = 'saved'; fail = true; globalThis.document.visibilityState = 'visible';
    nodes(render()).find(n => n.props?.children === 'Refresh ledger').props.onClick(); await new Promise(resolve => setImmediate(resolve));
    assert.match(JSON.stringify(render()), /Couldn’t refresh the ledger/);
  } finally { globalThis.window = oldWindow; globalThis.document = oldDocument; }
});

test('draught wastage picker combines keg sizes by name/flavour/type, estimates normalized size costs and never merges stock records', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-draught-wastage-groups');
  const base = { id: '30', name: 'Bare Bones', category: 'Draught', pack: '30L keg', unit: 'keg', cost: 60, supplierId: 's', stock: { pub: 2 } };
  const products = [base, { ...base, id: '50', pack: '50L keg', cost: 150 }, { ...base, id: '50-duplicate', pack: '50L keg', cost: 150, supplierId: 'other' }, { ...base, id: 'cask', pack: '9 gallon cask', unit: 'cask' }, { ...base, id: 'flavour', flavour: 'Berry' }, { ...base, id: 'archived', archived: true, cost: 999 }, { ...base, id: 'gin', category: 'Spirits', name: 'Gin', unit: 'each', pack: '700ml' }];
  const before = structuredClone(products);
  const picker = lib.wastagePickerProducts(products);
  assert.equal(picker.filter(p => p.category === 'Draught' && p.unit === 'keg' && !p.flavour).length, 1);
  assert.equal(picker.length, 4); assert.deepEqual(products, before);
  assert.equal(lib.draughtWastageEstimate(base, products, 1000), 2.5, 'mean of £2/l and £3/l, duplicate size not overweighted');
  const record = { siteId: 'pub', productId: '30', unit: 'ml', quantity: 100, itemName: 'Bare Bones 30L' };
  assert.equal(lib.wastageGroupKey(record, products), lib.wastageGroupKey({ ...record, productId: '50' }, products));
  assert.notEqual(lib.wastageGroupKey(record, products), lib.wastageGroupKey({ ...record, siteId: 'other' }, products));
  assert.notEqual(lib.wastageGroupKey(record, products), lib.wastageGroupKey({ ...record, productId: 'cask' }, products));
  assert.notEqual(lib.wastageGroupKey(record, products), lib.wastageGroupKey({ ...record, productId: '50', unit: 'keg' }, products));
  assert.equal(lib.wastageDisplayName(record, products), 'Bare Bones');
  assert.equal(lib.draughtWastageEstimate({ ...base, pack: 'Unknown' }, [{ ...base, pack: 'Unknown' }], 500), null);
}));

test('wastage view offers Bare Bones once without pack labels and exports combined ml totals with averaged estimated cost', () => withFixture(async f => {
  const data = f.workspace.emptyCellarPayload().data;
  data.sites = [{ id: 'pub', name: 'Pub' }];
  data.suppliers = [{ id: 's', name: 'Supplier', sites: ['pub'] }];
  data.products = [{ id: '30', name: 'Bare Bones', category: 'Draught', pack: '30L keg', unit: 'keg', cost: 60, stock: { pub: 2 }, supplierId: 's' }, { id: '50', name: 'Bare Bones', category: 'Draught', pack: '50L keg', unit: 'keg', cost: 150, stock: { pub: 3 }, supplierId: 's' }];
  const waste = { date: '2026-11-18', siteId: 'pub', itemName: 'Bare Bones', unit: 'ml', recordedBy: 'Staff', notes: '' };
  const operations = { wastage: [{ ...waste, id: 'w30', productId: '30', quantity: 300 }, { ...waste, id: 'w50', productId: '50', quantity: 700 }], cleaning: [] };
  let index, pdf, submitted;
  const modules = ['cellar-data','cellar-draught-wastage','cellar-draught-wastage-groups','cellar-wastage-products','cellar-soft-drink-wastage','cellar-recipe-wastage','cellar-wastage-transfers'];
  const View = component('WastageView', {
    '@/lib/cellar-draught-setup': f.load('@/lib/cellar-draught-setup'),
    '@/lib/cellar-wastage-format': f.load('@/lib/cellar-wastage-format'),
    ...Object.fromEntries(modules.map(name => [`@/lib/${name}`, f.load(`@/lib/${name}`)])),
    react: { useState: initial => { const i = index++; return [i === 2 ? '2026-11-18' : i === 9 ? { date: '2026-11-18', siteId: 'pub', lines: [{ productId: '30', quantity: '500', unit: 'ml' }], recordedBy: '', notes: '' } : initial, () => {}]; }, useEffect() {}, useMemo: fn => fn() },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, siteName: () => 'Pub', money: String },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: (products, label) => Object.fromEntries(products.map(p => [p.id, label(p)])) },
    '@/lib/cellar-wastage-report': { downloadWastageReportPdf: options => { pdf = options; } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, siteId: 'pub', allowedSiteIds: ['pub'], canDo: () => true, ready: true, memberName: 'Staff', operations, recordWastage: records => { submitted = records; return null; } }) },
    sonner: { toast: { success() {}, error() {} } },
  });
  index = 0; const tree = View();
  const picker = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.id === 'wastage-product-0'));
  assert.equal(Object.keys(picker.props.items).length, 2); assert.match(picker.props.items['30'], /Bare Bones/); assert.doesNotMatch(picker.props.items['30'], /30L|50L/);
  const exportButton = nodes(tree).find(n => n.props?.onClick && [n.props?.children].flat().some(c => c === ' PDF')); exportButton.props.onClick();
  assert.equal(pdf.rows.length, 1); assert.equal(pdf.rows[0].itemName, 'Bare Bones'); assert.match(pdf.rows[0].quantityLabel, /1000 ml/); assert.equal(pdf.rows[0].estimatedValue, 2.5);
  nodes(tree).find(n => n.props?.children === 'Save all wastage').props.onClick();
  assert.equal(submitted[0].quantity, 500); assert.equal(submitted[0].unit, 'ml');
  assert.deepEqual(data.products.map(p => p.stock.pub), [2,3]);
}));

test('pub wastage range excludes foreign/archived suppliers and excluded products before combining draught sizes', () => withFixture(async f => {
  const { productsForPubWastage } = f.load('@/lib/cellar-wastage-products');
  const data = f.workspace.emptyCellarPayload().data;
  data.sites = [{ id: 'hop', name: 'Hop Pole', stockCountExcludedProductIds: ['excluded'] }, { id: 'other', name: 'Other' }];
  data.suppliers = [{ id: 'hop-s', sites: ['hop'] }, { id: 'other-s', sites: ['other'] }, { id: 'retired', sites: ['hop'], archived: true }];
  const base = { name: 'Bare Bones', category: 'Draught', unit: 'keg', pack: '30L keg', cost: 60 };
  data.products = [{ ...base, id: 'hop', supplierId: 'hop-s' }, { ...base, id: 'foreign', supplierId: 'other-s', cost: 999 }, { ...base, id: 'excluded', supplierId: 'hop-s' }, { ...base, id: 'retired', supplierId: 'retired' }, { ...base, id: 'archived', supplierId: 'hop-s', archived: true }, { ...base, id: 'recipe', recipeId: 'mix' }];
  data.cocktailRecipes = [{ id: 'mix', premixStockMlBySite: { other: 1000 } }];
  const before = structuredClone(data);
  assert.deepEqual(productsForPubWastage(data, 'hop').map(p => p.id), ['hop']);
  assert.deepEqual(productsForPubWastage(data, 'other').map(p => p.id), ['foreign', 'recipe']);
  assert.deepEqual(productsForPubWastage(data, '').map(p => p.id), []);
  const groups = f.load('@/lib/cellar-draught-wastage-groups');
  const eligible = productsForPubWastage(data, 'hop');
  assert.equal(groups.draughtWastageEstimate(eligible[0], eligible, 1000), 2);
  assert.deepEqual(data, before);
}));

test('server accepts catalogue wastage despite supplier assignments and stocktake exclusions, preserving historical entries', () => withFixture(async f => {
  const payload = f.workspace.emptyCellarPayload(); payload.data = cocktailWastageData(f);
  payload.data.suppliers[0].sites = ['privatePub'];
  payload.data.sites[0].stockCountExcludedProductIds = ['vodka'];
  payload.data.products.push({ ...payload.data.products[0], id: 'retired-product', archived: true });
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarMembership).values({ id: 'barstaff', userId: 'staff', groupId: 'group', role: 'Bar Staff', siteIds: ['pub'] });
  f.as('staff'); let snapshot = await f.actions.getCellarSnapshot('group');
  const waste = { id: 'w', productId: 'vodka', siteId: 'pub', date: '2026-11-18', itemName: 'Vodka', unit: 'ml', quantity: 25, recordedBy: 'Staff', notes: '' };
  snapshot.operations.wastage.push(waste);
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  const stored = (await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group')))[0];
  stored.payload.operations.wastage = [waste];
  await f.db.update(f.schema.cellarWorkspace).set({ payload: stored.payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  snapshot = await f.actions.getCellarSnapshot('group');
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  const reopened = await f.actions.getCellarSnapshot('group'); assert.equal(reopened.operations.wastage[0].id, 'w');
  for (const patch of [{ productId: 'retired-product' }, { productId: 'unknown' }, { siteId: 'privatePub' }]) {
    const bad = structuredClone(reopened); bad.operations.wastage.push({ ...waste, ...patch, id: 'invalid' });
    await assert.rejects(f.actions.saveCellarSnapshot(bad, bad.revision, 'group'), /assigned pub/);
  }
  await assert.rejects(f.actions.getCellarSnapshot('other'), /Set up your pub group/);
}));

test('wastage form searches the full catalogue, keeps selections and resets rows when pub changes', () => withFixture(async f => {
  const data = cocktailWastageData(f);
  data.suppliers = [{ id: 'supplier', name: 'Hop supplier', sites: ['pub'] }, { id: 'foreign-s', name: 'Other supplier', sites: ['privatePub'] }];
  data.products.push({ ...data.products[0], id: 'foreign', name: 'Other pub only', supplierId: 'foreign-s' });
  let hooks = [], index;
  const modules = ['cellar-data','cellar-draught-wastage','cellar-draught-wastage-groups','cellar-wastage-products','cellar-soft-drink-wastage','cellar-recipe-wastage','cellar-wastage-transfers'];
  const View = component('WastageView', {
    '@/lib/cellar-draught-setup': f.load('@/lib/cellar-draught-setup'),
    '@/lib/cellar-wastage-format': f.load('@/lib/cellar-wastage-format'),
    ...Object.fromEntries(modules.map(name => [`@/lib/${name}`, f.load(`@/lib/${name}`)])),
    react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = i === 2 ? '2026-11-18' : i === 9 ? { date: '2026-11-18', siteId: 'pub', lines: [{ productId: 'vodka', quantity: '25', unit: 'ml' }], recordedBy: '', notes: 'Keep notes' } : initial; return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }]; }, useEffect() {}, useMemo: fn => fn() },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, siteName: id => id, money: String },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: (products, label) => Object.fromEntries(products.map(p => [p.id, label(p)])) },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, siteId: 'pub', allowedSiteIds: ['pub', 'privatePub'], canDo: () => true, ready: true, memberName: 'Alex', operations: { wastage: [], cleaning: [] } }) },
  });
  const render = () => { index = 0; return View(); };
  let tree = render();
  const picker = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.id === 'wastage-product-0'));
  assert.equal('foreign' in picker.props.items, true); assert.ok('vodka' in picker.props.items);
  const search = () => nodes(tree).find(n => n.props?.id === 'wastage-search-0');
  search().props.onChange({ target: { value: 'other PUB' } }); tree = render();
  let searched = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.id === 'wastage-product-0'));
  assert.equal('foreign' in searched.props.items, true); assert.equal('mixer' in searched.props.items, false);
  assert.equal('vodka' in searched.props.items, true, 'selected item stays visible');
  assert.equal(nodes(tree).find(n => n.props?.id === 'wastage-quantity-0').props.value, '25');
  search().props.onChange({ target: { value: 'no-such-product' } }); tree = render();
  assert.match(JSON.stringify(tree), /No matching items/);
  search().props.onChange({ target: { value: '' } }); tree = render();
  searched = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.id === 'wastage-product-0'));
  assert.ok(Object.keys(searched.props.items).length > 2, 'clearing search restores choices');
  const section = nodes(tree).find(n => n.props?.['aria-label'] === 'Wastage items');
  const flat = nodes(section);
  const add = flat.findIndex(n => [n.props?.children].flat().some(c => c === ' Add item'));
  assert.ok(add > flat.findIndex(n => n.props?.id === 'wastage-quantity-0'));
  flat[add].props.onClick(); tree = render(); assert.ok(nodes(tree).some(n => n.props?.id === 'wastage-product-1'));
  const pub = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.id === 'wastage-site'));
  pub.props.onValueChange('privatePub'); tree = render();
  const nextPicker = nodes(tree).find(n => n.props?.onValueChange && nodes(n).some(c => c.props?.id === 'wastage-product-0'));
  assert.equal(nodes(tree).find(n => n.props?.id === 'wastage-search-0').props.value, '');
  assert.equal(nextPicker.props.value, 'choose-item'); assert.equal('vodka' in nextPicker.props.items, true); assert.equal('foreign' in nextPicker.props.items, true);
  assert.equal(nodes(tree).some(n => n.props?.id === 'wastage-product-1'), false);
  assert.equal(nodes(tree).find(n => n.props?.id === 'wastage-notes').props.value, 'Keep notes');
}));

test('wastage-only staff can save with untouched price-redacted document drafts; real draft edits stay forbidden', () => withFixture(async f => {
  const payload = f.workspace.emptyCellarPayload(); payload.data = cocktailWastageData(f);
  payload.reviewDrafts = [{ id: 'draft', reviewStatus: 'Unsaved', document: { id: 'unsaved-doc', siteId: 'pub', type: 'Invoice', supplierId: 'supplier', number: 'INV1', date: '2026-11-18', sourcePhotoId: 'private-photo', subtotal: 10, vat: 2, total: 12, lines: [{ id: 'line', description: 'Vodka', productId: 'vodka', quantity: 1, unitCost: 10, lineTotal: 10, credit: false }], status: 'Needs review', uploadedBy: 'Admin', comments: [] } }];
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await f.db.insert(f.schema.cellarMembership).values({ id: 'barstaff', userId: 'staff', groupId: 'group', role: 'Bar Staff', siteIds: ['pub'] });
  f.as('staff'); const snapshot = await f.actions.getCellarSnapshot('group');
  assert.equal(snapshot.reviewDrafts[0].document.total, 0); assert.equal(snapshot.reviewDrafts[0].document.sourcePhotoId, undefined);
  snapshot.operations.wastage.push({ id: 'leo-wastage', productId: 'vodka', siteId: 'pub', date: '2026-11-18', itemName: 'Vodka', quantity: 25, unit: 'ml', recordedBy: 'Forged', notes: '' });
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  let reopened = await f.actions.getCellarSnapshot('group');
  assert.equal(reopened.operations.wastage[0].recordedBy, 'staff');
  const changed = structuredClone(reopened); changed.reviewDrafts[0].document.number = 'CHANGED';
  await assert.rejects(f.actions.saveCellarSnapshot(changed, changed.revision, 'group'), /document reviews/);
  const deleted = structuredClone(reopened); deleted.reviewDrafts = [];
  await assert.rejects(f.actions.saveCellarSnapshot(deleted, deleted.revision, 'group'), /remove document reviews/);
  f.as('admin'); reopened = await f.actions.getCellarSnapshot('group');
  assert.deepEqual(reopened.reviewDrafts[0], payload.reviewDrafts[0], 'draft monetary values and private photo stay exactly intact');
}));


test('record-only transfers allow zero stock in either direction and never change balances on receipt or rejection', () => withFixture(async f => {
  const transfers = await transferFixture(f), lib = f.load('@/lib/cellar-transfer-units');
  f.as('admin');
  const rows = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  rows[0].payload.data.products[0].stock = { pub: 0, privatePub: 0 };
  await f.db.update(f.schema.cellarWorkspace).set({ payload: rows[0].payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  const before = (await f.actions.getCellarSnapshot('group')).data.products;
  const sent = await transfers.dispatchCellarTransfer({ ...transferInput(), quantity: 5, itemQuantity: 120 }, 'group');
  assert.equal(sent.recordOnly, true); assert.deepEqual(lib.transferMovements(sent), []);
  assert.match(lib.transferStatusLabel(sent), /record only/);
  await transfers.receiveCellarTransfer('group', sent.id, 'Accepted');
  const back = await transfers.dispatchCellarTransfer({ ...transferInput('44444444-4444-4444-8444-444444444444'), fromSiteId: 'privatePub', toSiteId: 'pub', quantity: 8, itemQuantity: 192 }, 'group');
  await transfers.receiveCellarTransfer('group', back.id, 'Rejected');
  assert.deepEqual((await f.actions.getCellarSnapshot('group')).data.products, before);
  for (const quantity of [0, -1, NaN, Infinity]) await assert.rejects(transfers.dispatchCellarTransfer({ ...transferInput(), quantity }, 'group'), /valid transfer/);
}));

test('legacy pending receipt and rejection still reconcile stock deducted before record-only transfers', () => withFixture(async f => {
  const transfers = await transferFixture(f); f.as('admin');
  const rows = await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  const payload = rows[0].payload;
  const base = { date: '2026-11-18', fromSiteId: 'pub', toSiteId: 'privatePub', productId: 'beer', quantity: 1, unit: 'case', transferredBy: 'Earlier staff', notes: '', status: 'Pending' };
  payload.data.transfers = [{ ...base, id: 'legacy-accept' }, { ...base, id: 'legacy-reject' }];
  payload.data.products[0].stock.pub = 0;
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  await transfers.receiveCellarTransfer('group', 'legacy-accept', 'Accepted');
  await transfers.receiveCellarTransfer('group', 'legacy-reject', 'Rejected');
  await transfers.receiveCellarTransfer('group', 'legacy-reject', 'Rejected');
  const all = await f.actions.getCellarSnapshot('group');
  assert.equal(all.data.products[0].stock.pub, 1); assert.equal(all.data.products[0].stock.privatePub, 4);
}));


test('wastage spirit reports use 25 ml shots, preserve fractions and never guess unknown legacy packs', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-wastage-format');
  const spirit = { id: 'gin', category: 'Spirits', unit: 'bottle', pack: '70cl bottle', containerMl: 700 };
  assert.equal(lib.spiritWastageQuantityLabel(50, 'ml', spirit), '2 shots (50 ml)');
  assert.equal(lib.spiritWastageQuantityLabel(25, 'ml', spirit), '1 shot (25 ml)');
  assert.equal(lib.spiritWastageQuantityLabel(12.5, 'ml', spirit), '0.5 shots (12.5 ml)');
  assert.equal(lib.spiritWastageQuantityLabel(0.5, 'bottle', spirit), '14 shots (350 ml)');
  assert.equal(lib.spiritWastageQuantityLabel(1, 'case', { ...spirit, unit: 'case', bottlesPerCase: 6 }), '168 shots (4,200 ml)');
  assert.equal(lib.spiritWastageQuantityLabel(1, 'bottle', { ...spirit, pack: 'unknown', containerMl: undefined }), null);
  assert.equal(lib.spiritWastageQuantityLabel(50, 'ml', { ...spirit, category: 'Wine' }), null);
  assert.equal(lib.spiritWastageQuantityLabel(50, 'ml', undefined), null);
  const row = (category, itemName, siteName = 'Pub') => ({ category, itemName, siteName });
  const rows = [row('Uncategorised', 'Old item'), row('Spirits', 'Vodka'), row('Wine', 'House white'), row('Spirits', 'Gin', 'Zoo'), row('Draught', 'Ale'), row('Spirits', 'Gin', 'Alpha')];
  const before = structuredClone(rows);
  assert.deepEqual(lib.sortWastageReportRows(rows).map(r => r.itemName + '/' + r.siteName), ['Ale/Pub', 'Gin/Alpha', 'Gin/Zoo', 'Vodka/Pub', 'House white/Pub', 'Old item/Pub']);
  assert.deepEqual(rows, before);
  assert.equal(lib.wastageCategory(undefined), 'Uncategorised');
}));

test('wastage PDF groups categories, repeats headings across pages and keeps transfers separate', () => withFixture(async f => {
  const report = f.load('@/lib/cellar-wastage-report');
  const row = { category: 'Spirits', dateRange: '18/11/2026', siteName: 'Our pub', itemName: 'Gin', entryCount: 1, quantityLabel: '2 shots (50 ml)', estimatedValue: 9.87 };
  const rows = Array.from({ length: 70 }, (_, i) => ({ ...row, itemName: `Gin ${i}` }));
  rows.unshift({ ...row, category: 'Wine', itemName: 'Wine' });
  rows.push({ ...row, category: 'Draught', itemName: 'Ale' });
  const options = { rows, fromDate: '2026-11-18', toDate: '2026-11-18', scopeName: 'Our pub', showPrices: true, estimatedTotal: 999.99 };
  const pdf = report.createWastageReportPdf(options);
  const output = pdf.output();
  assert.ok(pdf.getNumberOfPages() > 2);
  assert.ok(output.indexOf('(Draught)') < output.indexOf('25 ml per shot'));
  assert.ok(output.indexOf('25 ml per shot') < output.indexOf('(Wine)'));
  assert.ok((output.match(/25 ml per shot/g) || []).length >= 3);
  assert.match(output, /2 shots/); assert.match(output, /50 ml/); assert.match(output, /Gin 69/);
  assert.match(output, /\/F2 11 Tf/, 'quantities use larger bold type');
  assert.doesNotMatch(report.createWastageReportPdf({ ...options, showPrices: false }).output(), /(?:9\.87|999\.99)\) Tj|EST\. VALUE/);
}));

test('wastage CSV and PDF exports share category order and shot totals without changing source entries', () => withFixture(async f => {
  const data = f.workspace.emptyCellarPayload().data;
  data.sites = [{ id: 'pub', name: 'Pub' }];
  data.suppliers = [{ id: 's', name: 'Supplier', sites: ['pub'] }];
  const base = { unit: 'bottle', pack: '70cl bottle', containerMl: 700, supplierId: 's', stock: { pub: 5 }, cost: 14 };
  data.products = [{ ...base, id: 'gin', name: 'Gin', category: 'Spirits' }, { ...base, id: 'wine', name: 'Wine', category: 'Wine' }];
  const record = { date: '2026-11-18', siteId: 'pub', unit: 'ml', quantity: 25, recordedBy: 'Staff', notes: '' };
  const operations = { wastage: [{ ...record, id: 'wine', productId: 'wine', itemName: 'Wine' }, { ...record, id: 'g1', productId: 'gin', itemName: 'Gin' }, { ...record, id: 'g2', productId: 'gin', itemName: 'Gin' }], cleaning: [] };
  const before = structuredClone({ data, operations });
  let index, csv, pdf, showPrices = true;
  const modules = ['cellar-data','cellar-draught-wastage','cellar-draught-wastage-groups','cellar-wastage-products','cellar-soft-drink-wastage','cellar-recipe-wastage','cellar-wastage-transfers','cellar-wastage-format'];
  const View = component('WastageView', {
    '@/lib/cellar-draught-setup': f.load('@/lib/cellar-draught-setup'),
    ...Object.fromEntries(modules.map(name => [`@/lib/${name}`, f.load(`@/lib/${name}`)])),
    react: { useState: initial => { const i = index++; return [i === 2 ? '2026-11-18' : initial, () => {}]; }, useEffect() {}, useMemo: fn => fn() },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, siteName: () => 'Pub', money: String, downloadCsv: (name, rows) => { csv = rows; } },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => ({}) },
    '@/lib/cellar-wastage-report': { downloadWastageReportPdf: options => { pdf = options; } },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, siteId: 'pub', allowedSiteIds: ['pub'], canDo: action => action !== 'view-prices' || showPrices, ready: true, memberName: 'Staff', operations }) },
  });
  const run = () => { index = 0; for (const button of nodes(View()).filter(n => n.props?.onClick && [n.props.children].flat().some(c => c === ' PDF' || c === ' CSV'))) button.props.onClick(); };
  run();
  index = 0;
  assert.ok(nodes(View()).some(n => /text-lg font-bold/.test(n.props?.className ?? '') && /1 shot/.test(String(n.props?.children))), 'register quantities are prominent');
  assert.equal(pdf.rows.length, 2); assert.equal(pdf.rows[0].category, 'Spirits'); assert.equal(pdf.rows[1].category, 'Wine');
  assert.equal(pdf.rows[0].quantityLabel, '2 shots (50 ml)'); assert.equal(pdf.rows[0].entryCount, 2); assert.equal(pdf.rows[0].estimatedValue, 1);
  assert.match(pdf.rows[0].entryDetails, /1 shot/);
  assert.equal(csv[0][0], 'Category'); assert.equal(csv[1][0], 'Spirits'); assert.equal(csv[1][4], '2 shots (50 ml)'); assert.equal(csv[2][0], 'Wine');
  showPrices = false; run(); assert.equal(pdf.showPrices, false); assert.doesNotMatch(JSON.stringify(csv[0]), /Estimated/); assert.equal(csv[1].length, 7);
  assert.deepEqual({ data, operations }, before);
}));


test('combined paperwork PDF keeps wastage category sections and 25 ml spirit shots', () => withFixture(async f => {
  const { jsPDF } = nativeRequire('jspdf');
  const originalSave = jsPDF.API.save;
  let output;
  jsPDF.API.save = function () { output = this.output(); return this; };
  const products = [{ id: 'gin', name: 'Gin', category: 'Spirits', unit: 'bottle', pack: '70cl bottle', containerMl: 700 }];
  const record = { id: 'w1', date: '2026-11-18', siteId: 'pub', productId: 'gin', itemName: 'Gin', unit: 'ml', quantity: 50, recordedBy: 'Staff', notes: '' };
  const options = { documents: [], counts: [], transfers: [], cleaning: [], suppliers: [], sites: [{ id: 'pub', name: 'Pub' }], products, wastage: [record, { ...record, id: 'w2', productId: 'missing', itemName: 'Historical product', unit: 'each', quantity: 1 }], fromDate: '2026-11-18', toDate: '2026-11-18', showPrices: false };
  const before = structuredClone(options);
  try {
    await f.load('@/lib/cellar-report-pdf').downloadCellarReportPdf(options);
    const text = [...output.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(match => match[1].replace(/\\([\\()])/g, '$1')).join(' ');
    assert.match(text, /25 ml per shot/); assert.match(text, /2 shots \(50 ml\)/);
    assert.match(output, /\/F2 11 Tf/, 'combined PDF quantities use larger bold type');
    assert.match(output, /Uncategorised/); assert.match(output, /Historical product/);
    assert.ok(output.indexOf('25 ml per shot') < output.indexOf('Uncategorised'));
    assert.deepEqual(options, before);
  } finally { jsPDF.API.save = originalSave; }
}));


test('line cleaning selects unconnected draught products, records only checked rows and clears on pub changes', () => withFixture(async f => {
  const data = f.workspace.emptyCellarPayload().data;
  data.sites = [{ id: 'pub', name: 'Pub', draughtLines: [{ productId: 'connected', cleaningPints: 4 }] }, { id: 'privatePub', name: 'Other pub' }];
  data.suppliers = [{ id: 's', name: 'Supplier', sites: ['pub'] }, { id: 'other', sites: ['privatePub'] }, { id: 'retired', sites: ['pub'], archived: true }];
  const base = { name: 'Beer', category: 'Draught', unit: 'keg', pack: '20L keg', supplierId: 's', stock: { pub: 8 }, opening: { pub: 8 }, cost: 70 };
  data.products = [
    { ...base, id: 'connected' }, { ...base, id: 'unconnected', name: 'Cider', draughtType: 'Draught cider' },
    { ...base, id: 'cask', name: 'Ale', pack: '9 gallon cask', unit: 'cask' },
    { ...base, id: 'archived', archived: true }, { ...base, id: 'foreign', supplierId: 'other' },
    { ...base, id: 'retired-supplier', supplierId: 'retired' }, { ...base, id: 'spirit', category: 'Spirits' },
  ];
  const before = structuredClone(data);
  let index = 0, states = [], operations = { wastage: [], cleaning: [] }, errors = [], csv;
  const modules = ['cellar-data', 'cellar-draught-setup', 'cellar-draught-wastage', 'cellar-draught-wastage-groups', 'cellar-wastage-products', 'cellar-soft-drink-wastage', 'cellar-recipe-wastage', 'cellar-wastage-transfers', 'cellar-wastage-format'];
  const View = component('WastageView', {
    ...Object.fromEntries(modules.map(name => [`@/lib/${name}`, f.load(`@/lib/${name}`)])),
    react: { useState: initial => { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], next => { states[i] = typeof next === 'function' ? next(states[i]) : next; }]; }, useEffect() {}, useMemo: fn => fn() },
    '@/lib/cellar-utils': { formatQuantity: String, dateLabel: String, siteName: id => id, money: String, downloadCsv: (name, rows) => { csv = rows; } },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => ({}) },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ data, siteId: 'pub', allowedSiteIds: ['pub', 'privatePub'], canDo: () => true, ready: true, memberName: 'Staff', operations, setOperations: fn => { operations = fn(operations); } }) },
    sonner: { toast: { success() {}, error: message => errors.push(message) } },
  });
  const render = () => { index = 0; return View(); };
  const button = label => nodes(render()).find(n => n.props?.children === label);
  const check = (id, value) => nodes(render()).find(n => n.props?.id === `clean-product-${id}`).props.onCheckedChange(value);
  const input = id => nodes(render()).find(n => n.props?.id === id);
  render();
  states[10] = { ...states[10], siteId: 'pub', date: '2026-11-30', time: '10:30', method: 'Solution', cleanedBy: 'Staff' };
  assert.deepEqual(nodes(render()).filter(n => n.props?.id?.startsWith('clean-product-')).map(n => n.props.id).sort(), ['clean-product-cask', 'clean-product-connected', 'clean-product-unconnected']);
  assert.equal(button('Save cleaning records').props.disabled, true);
  check('connected', true); assert.equal(states[10].linePints.connected, '4');
  check('connected', false); check('unconnected', true); assert.equal(states[10].linePints.unconnected, '3');
  const pints = () => nodes(render()).find(n => n.props?.['aria-label']?.startsWith('Pints drawn off for Cider'));
  pints().props.onChange({ target: { value: '' } }); button('Save cleaning records').props.onClick();
  assert.equal(operations.cleaning.length, 0); assert.match(errors.pop(), /positive pint/);
  pints().props.onChange({ target: { value: '2.5' } });
  const form = nodes(render()).find(n => n.type === 'DialogContent' && nodes(n).some(child => child.props?.id === 'cleaning-site'));
  const formText = nodes(form).flatMap(n => [n.props?.children].flat(Infinity)).filter(v => typeof v === 'string').join(' ');
  assert.doesNotMatch(formText, /\bml\b/);
  assert.ok(nodes(form).some(n => n.props?.htmlFor === pints().props.id && n.props?.children === 'Pints drawn off'));
  button('Save cleaning records').props.onClick();
  assert.equal(operations.cleaning.length, 1); assert.equal(operations.cleaning[0].productId, 'unconnected');
  assert.equal(operations.cleaning[0].amountMl, Math.round(2.5 * 568), 'preserves the existing cleaning pint conversion');
  assert.equal(operations.cleaning[0].method, 'Solution'); assert.equal(operations.cleaning[0].cleanedBy, 'Staff');
  // Show saved volumes in every register mode and export only pints, not ml.
  states[0] = 'cleaning'; states[2] = '2026-11-30';
  for (const period of ['day', 'week', 'month']) {
    states[1] = period;
    const text = nodes(render()).flatMap(n => [n.props?.children].flat(Infinity)).filter(v => typeof v === 'string').join(' ');
    assert.match(text, /2.5\s+pints/);
    assert.doesNotMatch(text, /1,?420 ml/);
  }
  nodes(render()).find(n => n.type === 'Button' && [n.props?.children].flat().some(child => typeof child === 'string' && child.trim() === 'CSV')).props.onClick();
  assert.equal(csv[0].includes('Total draw-off (ml)'), false);
  assert.equal(csv[1][csv[0].indexOf('Total draw-off (pints)')], '2.5');
  check('cask', true);
  nodes(render()).find(n => n.props?.onValueChange && nodes(n).some(child => child.props?.id === 'cleaning-site')).props.onValueChange('privatePub');
  assert.deepEqual(states[10].linePints, {}); assert.equal(input('clean-product-foreign').props.checked, false);
  assert.deepEqual(data, before, 'cleaning does not change setup, products or stock');
  const snapshot = await f.workspace.readCellarSnapshot((await f.db.select().from(f.schema.cellarMembership))[0], 'admin');
  snapshot.data = data;
  snapshot.operations.cleaning = operations.cleaning;
  f.as('admin');
  await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
  const [saved] = await f.db.select().from(f.schema.cellarWorkspace);
  assert.equal(saved.payload.operations.cleaning[0].productId, 'unconnected', 'server persists an unconnected product');
}));

test('20 litre draught packs retain keg volume, counts and costs', () => withFixture(async f => {
  const lib = f.load('@/lib/cellar-data');
  const product = { category: 'Draught', unit: 'keg', pack: '20L keg', cost: 80 };
  assert.equal(lib.stockUnitVolumeMl(product), 20000);
  assert.equal(50 / lib.stockUnitVolumeMl(product) * product.cost, 0.2);
}));


test('cleaning PDF exports show pints only and retain source amounts', () => withFixture(async f => {
  const { jsPDF } = nativeRequire('jspdf');
  const originalSave = jsPDF.API.save;
  let output, pages;
  jsPDF.API.save = function () { output = this.output(); pages = this.getNumberOfPages(); return this; };
  const row = { dateRange: '30/11/2026', site: 'Pub', line: 'Beer', cleanCount: 1, amountMl: 1420, methods: 'Solution', cleanedBy: 'Staff', checkedBy: '', nextDueDate: '', notes: '' };
  const rows = Array.from({ length: 70 }, (_, i) => ({ ...row, amountMl: i % 2 ? 1704 : 1420 }));
  const before = structuredClone(rows);
  try {
    f.load('@/lib/cellar-cleaning-report').downloadCellarCleaningReportPdf({ rows, fromDate: '2026-11-30', toDate: '2026-11-30', scopeName: 'Pub' });
    assert.ok(pages > 1); assert.match(output, /2.5 pints/); assert.match(output, /3 pints/);
    assert.doesNotMatch(output, /(?:1,?420|1,?704) ml/); assert.deepEqual(rows, before);
    const record = { id: 'c', date: '2026-11-30', time: '10:00', siteId: 'pub', productId: 'beer', lineName: 'Beer', amountMl: 1420, method: 'Solution', cleanedBy: 'Staff', checkedBy: '', nextDueDate: '', notes: '' };
    const options = { documents: [], counts: [], transfers: [], wastage: [], cleaning: [record, { ...record, id: 'legacy', amountMl: undefined }], suppliers: [], sites: [{ id: 'pub', name: 'Pub', draughtLines: [{ productId: 'beer', cleaningPints: 3 }] }], products: [], fromDate: '2026-11-30', toDate: '2026-11-30', showPrices: false };
    const saved = structuredClone(options);
    await f.load('@/lib/cellar-report-pdf').downloadCellarReportPdf(options);
    assert.match(output, /2.5 pints/); assert.match(output, /3 pints/); assert.match(output, /Not recorded/);
    assert.doesNotMatch(output, /1,?420 ml/); assert.deepEqual(options, saved);
  } finally { jsPDF.API.save = originalSave; }
}));

// History is server-owned and deliberately absent from browser snapshots. A small
// valid edit must not be limited by how much audit history the group already has.
async function seedLargeCountHistory(f) {
  const payload = f.workspace.emptyCellarPayload();
  payload.data.sites = [{ id: 'pub', name: 'Pub' }, { id: 'privatePub', name: 'Other pub' }];
  payload.data.suppliers = [{ id: 's', name: 'Supplier', sites: ['pub', 'privatePub'], categories: ['Wine'] }];
  payload.data.products = [{ id: 'wine', name: 'Wine', category: 'Wine', supplierId: 's', pack: '750ml', unit: 'bottle', cost: 5, par: 3, stock: { pub: 10, privatePub: 17 }, opening: {} }];
  const at = new Date().toISOString();
  const audit = Array.from({ length: 4000 }, (_, i) => ({
    id: `event-${i}`, actorId: 'admin', actorName: 'Admin', at, action: 'Updated',
    changes: [{ productId: 'wine', product: 'Wine · 750ml', unit: 'bottle', area: 'Bar', before: 1, after: 2, checkedBefore: true, checkedAfter: true }],
    removed: [], restored: [], areasChanged: false, notes: [],
  }));
  payload.data.counts = [{ id: 'count', date: at.slice(0, 10), siteId: 'pub', type: 'Full', status: 'In progress', takenBy: 'Admin', quantities: { wine: 0 }, expected: { wine: 10 }, locations: f.load('@/lib/cellar-count-locations').freshCountLocations(), progress: {}, audit }];
  assert.ok(Buffer.byteLength(JSON.stringify(payload)) > 850_000);
  await f.db.update(f.schema.cellarWorkspace).set({ payload }).where(eq(f.schema.cellarWorkspace.groupId, 'group'));
  return payload;
}

for (const operation of ['product', 'wastage', 'count']) {
  test(`${operation} saves with more than 850KB of retained count history without losing records`, () => withFixture(async f => {
    const original = await seedLargeCountHistory(f);
    f.as('admin');
    const snapshot = await f.actions.getCellarSnapshot('group');
    assert.equal(snapshot.data.counts[0].audit, undefined, 'history stays off the wire');
    if (operation === 'product') snapshot.data.products.push({ ...original.data.products[0], id: 'new-product', name: 'New wine', stock: { pub: 0, privatePub: 0 }, opening: {} });
    if (operation === 'wastage') snapshot.operations.wastage.push({ id: 'new-waste', date: new Date().toISOString().slice(0, 10), siteId: 'pub', productId: 'wine', itemName: 'Wine', quantity: 1, unit: 'bottle', recordedBy: 'Admin', notes: 'Spill' });
    if (operation === 'count') snapshot.data.counts[0] = f.load('@/lib/cellar-count-progress').recordCountQuantity(snapshot.data.counts[0], 'area-1', 'wine', 1.25);
    assert.ok(Buffer.byteLength(JSON.stringify(snapshot)) < 850_000);
    const saved = await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
    assert.equal(saved.revision, snapshot.revision + 1);
    const stored = (await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group')))[0];
    const events = stored.payload.data.counts[0].audit;
    assert.deepEqual(events.slice(0, original.data.counts[0].audit.length), original.data.counts[0].audit);
    assert.equal(events.length, original.data.counts[0].audit.length + (operation === 'count' ? 1 : 0));
    assert.deepEqual(stored.payload.data.products[0], original.data.products[0], 'neither pub balance is changed');
    const reopened = await f.actions.getCellarSnapshot('group');
    assert.equal(reopened.data.counts[0].audit, undefined);
    if (operation === 'product') assert.equal(reopened.data.products.find(p => p.id === 'new-product').name, 'New wine');
    if (operation === 'wastage') assert.equal(reopened.operations.wastage[0].id, 'new-waste');
    if (operation === 'count') {
      assert.equal(reopened.data.counts[0].quantities.wine, 1.25);
      assert.equal(events.at(-1).actorId, 'admin');
    }
    const stale = await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group');
    assert.ok(stale.conflict, 'large workspaces still enforce revision conflicts');
    assert.equal((await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group')))[0].revision, saved.revision);
  }));
}

test('large count history does not bypass staff permissions, pub scope or the incoming request limit', () => withFixture(async f => {
  const original = await seedLargeCountHistory(f);
  await f.db.insert(f.schema.cellarMembership).values({ id: 'bar', userId: 'staff', groupId: 'group', role: 'Bar Staff', siteIds: ['pub'] });
  f.as('staff');
  const snapshot = await f.actions.getCellarSnapshot('group');
  const forbidden = structuredClone(snapshot);
  forbidden.data.products.push({ ...original.data.products[0], id: 'not-allowed', stock: {}, opening: {} });
  await assert.rejects(f.actions.saveCellarSnapshot(forbidden, snapshot.revision, 'group'), /Manage products/);
  const waste = { id: 'staff-waste', date: new Date().toISOString().slice(0, 10), siteId: 'pub', productId: 'wine', itemName: 'Wine', quantity: 1, unit: 'bottle', recordedBy: 'Fake', notes: 'Spill' };
  const foreign = structuredClone(snapshot); foreign.operations.wastage.push({ ...waste, siteId: 'privatePub' });
  await assert.rejects(f.actions.saveCellarSnapshot(foreign, snapshot.revision, 'group'), /assigned pub/);
  const oversized = structuredClone(snapshot); oversized.operations.wastage.push({ ...waste, notes: 'x'.repeat(850_000) });
  await assert.rejects(f.actions.saveCellarSnapshot(oversized, snapshot.revision, 'group'), /too large to save/);
  snapshot.operations.wastage.push(waste);
  assert.equal((await f.actions.saveCellarSnapshot(snapshot, snapshot.revision, 'group')).revision, snapshot.revision + 1);
  const stored = (await f.db.select().from(f.schema.cellarWorkspace).where(eq(f.schema.cellarWorkspace.groupId, 'group')))[0].payload;
  assert.deepEqual(stored.data.counts[0].audit, original.data.counts[0].audit);
  assert.deepEqual(stored.data.products, original.data.products);
  assert.equal(stored.operations.wastage[0].recordedBy, 'staff');
}));

test('large retained history never blocks transfer dispatch, handover or receipt and remains intact', () => withFixture(async f => {
  const actions = await transferFixture(f);
  const original = await seedLargeCountHistory(f);
  const base = { ...transferInput(), productId: 'wine', quantity: 1, itemQuantity: undefined };
  f.as('staff');
  const single = await actions.dispatchCellarTransfer(base, 'group');
  const batch = { ...base, items: [{ ...base, requestId: '22222222-2222-4222-8222-222222222222' }] };
  const sent = await actions.dispatchCellarTransferBatch(batch, 'group');
  assert.deepEqual(await actions.dispatchCellarTransferBatch(batch, 'group'), sent, 'unchanged retries do not duplicate records');
  await actions.dispatchCellarTransferBatch({ ...batch, toSiteId: 'pub', toLocation: 'Kitchen', items: [{ ...base, requestId: '33333333-3333-4333-8333-333333333333' }] }, 'group');
  const [beforeInvalid] = await f.db.select().from(f.schema.cellarWorkspace);
  await assert.rejects(actions.dispatchCellarTransferBatch({ ...batch, items: [{ ...base, requestId: '44444444-4444-4444-8444-444444444444' }, { ...base, requestId: '55555555-5555-4555-8555-555555555555', productId: 'missing' }] }, 'group'), /active stock product/);
  const [afterInvalid] = await f.db.select().from(f.schema.cellarWorkspace);
  assert.deepEqual(afterInvalid, beforeInvalid, 'invalid batches still roll back completely');
  await assert.rejects(actions.dispatchCellarTransferBatch({ ...batch, notes: 'x'.repeat(2001) }, 'group'), /valid transfer details/);
  await assert.rejects(actions.dispatchCellarTransferBatch({ ...batch, items: Array(51).fill(base) }, 'group'), /1–50/);
  await assert.rejects(actions.receiveCellarTransfer('group', single.id, 'Accepted'), /receiving pub/);
  f.as('wrongEmail');
  await actions.receiveCellarTransfer('group', single.id, 'Accepted');
  await actions.receiveCellarTransfer('group', single.id, 'Accepted');
  await actions.receiveCellarTransfer('group', sent[0].id, 'Rejected');
  const [stored] = await f.db.select().from(f.schema.cellarWorkspace);
  assert.equal(stored.payload.data.transfers.length, 3);
  assert.deepEqual(stored.payload.data.transfers.map(t => t.status), [undefined, 'Rejected', 'Accepted']);
  assert.deepEqual(stored.payload.data.counts, original.data.counts, 'all history remains byte-for-byte equivalent');
  assert.deepEqual(stored.payload.data.products, original.data.products, 'no stock changes');
}));

test('multi-item transfer batches commit together, retry safely and retain per-item receipt with no stock changes', () => withFixture(async f => {
  const actions = await transferFixture(f);
  const [row] = await f.db.select().from(f.schema.cellarWorkspace);
  row.payload.data.products.push({ ...row.payload.data.products[0], id: 'cider', name: 'Cider' });
  await f.db.update(f.schema.cellarWorkspace).set({ payload: row.payload });
  const input = { ...transferInput(), items: [transferInput(), { ...transferInput('22222222-2222-4222-8222-222222222222'), productId: 'cider', quantity: 3, itemQuantity: 72 }] };
  f.as('staff');
  const sent = await actions.dispatchCellarTransferBatch(input, 'group');
  assert.equal(sent.length, 2); assert.ok(sent.every(t => t.status === 'Pending' && t.recordOnly && t.transferredBy === 'staff'));
  assert.deepEqual(await actions.dispatchCellarTransferBatch(input, 'group'), sent);
  let [stored] = await f.db.select().from(f.schema.cellarWorkspace);
  assert.equal(stored.payload.data.transfers.length, 2);
  assert.deepEqual(stored.payload.data.products.map(p => p.stock), row.payload.data.products.map(p => p.stock));
  await assert.rejects(actions.dispatchCellarTransferBatch({ ...input, notes: 'Changed after dispatch' }, 'group'), /reference/);
  f.as('wrongEmail');
  await actions.receiveCellarTransfer('group', sent[0].id, 'Accepted');
  await actions.receiveCellarTransfer('group', sent[1].id, 'Rejected');
  [stored] = await f.db.select().from(f.schema.cellarWorkspace);
  assert.deepEqual(stored.payload.data.products.map(p => p.stock), row.payload.data.products.map(p => p.stock));
  assert.deepEqual(stored.payload.data.transfers.map(t => t.status).sort(), ['Accepted', 'Rejected']);
}));

test('invalid batch lines roll back all records and revision; duplicate products, bad conversion and unauthorised sends are refused', () => withFixture(async f => {
  const actions = await transferFixture(f); f.as('staff');
  const input = { ...transferInput(), items: [transferInput(), { ...transferInput('22222222-2222-4222-8222-222222222222'), productId: 'missing' }] };
  const [before] = await f.db.select().from(f.schema.cellarWorkspace);
  await assert.rejects(actions.dispatchCellarTransferBatch(input, 'group'), /active stock product/);
  const [after] = await f.db.select().from(f.schema.cellarWorkspace);
  assert.equal(after.revision, before.revision); assert.deepEqual(after.payload, before.payload);
  await assert.rejects(actions.dispatchCellarTransferBatch({ ...input, items: [transferInput(), { ...input.items[1], productId: 'beer' }] }, 'group'), /different products/);
  for (const items of [[], Array(51).fill(transferInput()), [{ ...transferInput(), quantity: 0 }], [{ ...transferInput(), itemQuantity: 2 }]]) {
    await assert.rejects(actions.dispatchCellarTransferBatch({ ...input, items }, 'group'));
  }
  await assert.rejects(actions.dispatchCellarTransferBatch({ ...input, fromSiteId: 'privatePub', toSiteId: 'pub', items: [transferInput()] }, 'group'), /assigned pub/);
  await assert.rejects(actions.dispatchCellarTransferBatch({ ...input, toSiteId: 'foreign', items: [transferInput()] }, 'group'), /two pubs/);
  f.as('otherAdmin'); await assert.rejects(actions.dispatchCellarTransferBatch({ ...input, items: [transferInput()] }, 'group'), /access/);
  f.as('admin');
  before.payload.rolePermissionOverrides = { 'Site Manager': { 'transfer-stock': false } };
  await f.db.update(f.schema.cellarWorkspace).set({ payload: before.payload });
  f.as('staff'); await assert.rejects(actions.dispatchCellarTransferBatch({ ...input, items: [transferInput()] }, 'group'), /role/);
}));

test('batched internal handovers save immediately, remain retry-safe and never change stock', () => withFixture(async f => {
  const actions = await transferFixture(f); f.as('staff');
  const input = { ...transferInput(), toSiteId: 'pub', toLocation: 'Hop Pole Kitchen', items: [transferInput()] };
  const saved = await actions.dispatchCellarTransferBatch(input, 'group');
  assert.equal(saved[0].status, undefined); assert.equal(saved[0].recordOnly, true);
  await actions.dispatchCellarTransferBatch(input, 'group');
  const [row] = await f.db.select().from(f.schema.cellarWorkspace);
  assert.equal(row.payload.data.transfers.length, 1); assert.deepEqual(row.payload.data.products[0].stock, { pub: 2, privatePub: 3 });
  await assert.rejects(actions.dispatchCellarTransferBatch({ ...input, toLocation: 'Pub stock' }, 'group'), /different areas/);
}));

test('multi-item transfer PDF includes all quantities, wraps long products and paginates without dropping notes', () => withFixture(async f => {
  const { jsPDF } = nativeRequire('jspdf');
  const originalSave = jsPDF.API.save;
  let output, pages;
  jsPDF.API.save = function () { output = this.output(); pages = this.getNumberOfPages(); return this; };
  try {
    const items = Array.from({ length: 50 }, (_, i) => ({ product: `Product ${i} ${'long name '.repeat(6)}`, pack: '24 x 330ml', quantity: i + 1, unit: 'individual cans/bottles' }));
    f.load('@/lib/cellar-transfer-sheet').downloadStockTransferSheet({ ...items[0], items, reference: 'test', date: '2026-11-18', fromSite: 'Sender', fromLocation: 'Pub stock', toSite: 'Receiver', toLocation: 'Pub stock', recordOnly: true, transferredBy: 'Alex', notes: 'Final handover note' });
    assert.ok(pages > 1); assert.match(output, /Product 0/); assert.match(output, /Product 49/); assert.match(output, /Final handover note/); assert.match(output, /50 individual/);
  } finally { jsPDF.API.save = originalSave; }
}));

test('multi-item dialog adds/removes rows, validates every quantity and retries unchanged without false success', () => withFixture(async f => {
  let hooks = [], index, saveStatus = 'saved', fail = true, calls = [], sheet;
  const products = [
    { id: 'beer', name: 'Beer', category: 'Bottled Beer', pack: '24 x 330ml', unit: 'case', bottlesPerCase: 24, stock: { pub: 0 } },
    { id: 'gin', name: 'Gin', category: 'Spirits', pack: '700ml', unit: 'bottle', stock: { pub: 0 } },
  ];
  const View = component('SiteTransferDialog', {
    react: { useState: initial => { const i = index++; if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial; return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }]; }, useEffect: () => {} },
    '@/lib/cellar-data': f.load('@/lib/cellar-data'),
    '@/lib/cellar-transfer-units': f.load('@/lib/cellar-transfer-units'),
    '@/lib/cellar-utils': { formatQuantity: String },
    '@/lib/cellar-transfer-sheet': { downloadStockTransferSheet: details => { sheet = details; } },
    '@/components/cellar-book/ProductCategorySelectOptions': { getProductCategorySelectItems: () => ({}) },
    '@/components/cellar-book/CellarBookProvider': { useCellarBook: () => ({ groupId: 'group', saveStatus, refreshWorkspace: async () => { throw Error('Refresh unavailable'); } }) },
    '@/app/cellar-transfer-actions': { dispatchCellarTransferBatch: async input => { calls.push(structuredClone(input)); if (fail) throw Error('Try again'); return input.items.map(item => ({ ...input, ...item, id: item.requestId, recordOnly: true, status: 'Pending', unit: 'bottle' })); } },
  });
  const render = () => { index = 0; return View({ products, sites: [{ id: 'pub', name: 'Sender' }, { id: 'other', name: 'Receiver' }], defaultFromSiteId: 'pub', onClose() {} }); };
  let tree = render();
  const button = text => nodes(tree).find(n => n.props?.onClick && [n.props.children].flat().some(child => typeof child === 'string' && child.trim() === text));
  const select = id => nodes(tree).find(n => typeof n.props?.onValueChange === 'function' && nodes(n).some(c => c.props?.id === id));
  const enter = (id, value) => nodes(tree).find(n => n.props?.id === id).props.onChange({ target: { value } });
  select('transfer-product').props.onValueChange('beer'); tree = render(); enter('transfer-quantity', '2'); tree = render();
  button('Add another item').props.onClick(); tree = render();
  assert.equal(button('Dispatch for acceptance').props.disabled, true);
  select('transfer-product-1').props.onValueChange('gin'); tree = render(); enter('transfer-quantity-1', '3'); tree = render();
  assert.equal(button('Dispatch for acceptance').props.disabled, false);
  saveStatus = 'saving'; tree = render(); assert.equal(button('Dispatch for acceptance').props.disabled, true);
  saveStatus = 'saved'; tree = render();
  button('Dispatch for acceptance').props.onClick(); await new Promise(resolve => setImmediate(resolve)); tree = render();
  assert.match(JSON.stringify(tree), /Try again/); assert.doesNotMatch(JSON.stringify(tree), /Awaiting acceptance/);
  const alert = nodes(tree).find(n => n.props?.role === 'alert');
  assert.match(alert.props.className, /sticky bottom-0/, 'failure remains visible by the action rather than above the scrollable form');
  assert.ok(nodes(tree).indexOf(alert) > nodes(tree).indexOf(button('Dispatch for acceptance')));
  tree = render();
  assert.match(JSON.stringify(nodes(tree).find(n => n.props?.role === 'alert')), /Your entries are still here/, 'error persists across renders');
  assert.equal(nodes(tree).find(n => n.props?.id === 'transfer-quantity').props.value, '2');
  assert.deepEqual(calls[0].items.map(item => item.quantity), [2 / 24, 3]);
  fail = false; button('Dispatch for acceptance').props.onClick(); await new Promise(resolve => setImmediate(resolve)); tree = render();
  assert.deepEqual(calls[1], calls[0]); assert.match(JSON.stringify(tree), /Awaiting acceptance/); assert.match(JSON.stringify(tree), /was saved, but the workspace/);
  button('Download transfer sheet').props.onClick(); assert.equal(sheet.items.length, 2); assert.equal(sheet.items[0].quantity, 2); assert.equal(sheet.items[1].quantity, 3);
  // A fresh unsaved form can remove a row without losing the remaining quantity.
  hooks = []; tree = render(); button('Add another item').props.onClick(); tree = render();
  nodes(tree).find(n => n.props?.['aria-label'] === 'Remove item 2').props.onClick(); tree = render();
  assert.equal(nodes(tree).filter(n => n.props?.['aria-label']?.startsWith('Remove item')).length, 1);
}));


test('wastage entry eligibility includes all active catalogue products without changing report costing scope', () => withFixture(async f => {
  const { productsForWastageEntry, productsForPubWastage, searchWastageProducts } = f.load('@/lib/cellar-wastage-products');
  const data = cocktailWastageData(f);
  data.sites[0].stockCountExcludedProductIds = ['vodka'];
  data.suppliers[0].sites = ['privatePub'];
  data.products.push({ ...data.products[0], id: 'archived', archived: true });
  data.products.push({ ...data.products[0], id: 'fruit', name: 'Berry Gin', flavour: 'Raspberry', pack: '700ml', spiritType: 'Gin', supplierId: 'retired' });
  data.suppliers.push({ id: 'retired', name: 'Old Supplier', sites: [], archived: true });
  const before = structuredClone(data);
  const all = productsForWastageEntry(data, 'pub');
  assert.ok(all.some(p => p.id === 'vodka')); assert.ok(all.some(p => p.id === 'fruit'));
  assert.ok(!all.some(p => p.id === 'archived'));
  assert.deepEqual(productsForWastageEntry(data, ''), []);
  assert.deepEqual(productsForWastageEntry(data, 'outside-organisation'), []);
  assert.ok(!productsForPubWastage(data, 'pub').some(p => p.id === 'vodka'), 'report cost basis is unchanged');
  assert.deepEqual(searchWastageProducts(all, data.suppliers, '  RASPBERRY   gin 700ML ').map(p => p.id), ['fruit']);
  assert.deepEqual(searchWastageProducts(all, data.suppliers, 'old supplier').map(p => p.id), ['fruit']);
  assert.deepEqual(searchWastageProducts(all, data.suppliers, 'no match'), []);
  assert.deepEqual(searchWastageProducts(all, data.suppliers, ' '), all);
  assert.deepEqual(data, before);
  data.cocktailRecipes.forEach(recipe => { recipe.premixStockMlBySite.pub = 0; });
  assert.ok(productsForWastageEntry(data, 'pub').every(product => !product.recipeId), 'recipes still require prepared stock here');
}));
