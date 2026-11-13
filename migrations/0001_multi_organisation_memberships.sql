-- Review and apply to an isolated test database first, then back up production.
-- No rows are deleted. A user may join several organisations, but only once each.
BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS cellar_membership_group_user_idx
  ON cellar_membership (group_id, user_id);
DROP INDEX IF EXISTS cellar_membership_user_idx;
CREATE INDEX cellar_membership_user_idx ON cellar_membership (user_id);
COMMIT;
