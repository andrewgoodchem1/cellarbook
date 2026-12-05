-- Review/stage first. Additive: no existing memberships or email flags change.
BEGIN;
CREATE TABLE IF NOT EXISTS cellar_join_request (
  id text PRIMARY KEY,
  invite_id text NOT NULL REFERENCES cellar_invite(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cellar_join_request_invite_user_idx ON cellar_join_request(invite_id, user_id);
COMMIT;
