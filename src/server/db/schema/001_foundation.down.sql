-- LOCAL EMPTY/TEST DB ONLY. Production rollback uses restore, not destructive down SQL.
-- The runtime role is shared across databases; leave it intact.
DROP SCHEMA IF EXISTS studio CASCADE;
