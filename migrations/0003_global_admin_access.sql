-- Additive only: no membership, authentication or workspace records are changed.
CREATE TABLE IF NOT EXISTS cellar_global_admin_grant (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  granted_by text NOT NULL REFERENCES "user"(id),
  granted_at timestamp NOT NULL DEFAULT now(),
  revoked_by text REFERENCES "user"(id),
  revoked_at timestamp,
  CONSTRAINT cellar_global_admin_grant_check CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS cellar_global_admin_active_user_idx
  ON cellar_global_admin_grant(user_id) WHERE revoked_at IS NULL;
