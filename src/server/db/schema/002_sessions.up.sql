CREATE TABLE studio.auth_sessions (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  token_hash text NOT NULL CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id,user_id) REFERENCES studio.memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX auth_sessions_member_idx ON studio.auth_sessions(workspace_id,user_id);
ALTER TABLE studio.auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio.auth_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_session ON studio.auth_sessions FOR ALL TO studio_runtime
USING (workspace_id=NULLIF(current_setting('studio.workspace_id',true),'')::uuid
 AND user_id=NULLIF(current_setting('studio.user_id',true),'')::uuid
 AND studio.is_member(workspace_id))
WITH CHECK (workspace_id=NULLIF(current_setting('studio.workspace_id',true),'')::uuid
 AND user_id=NULLIF(current_setting('studio.user_id',true),'')::uuid
 AND studio.is_member(workspace_id));
GRANT SELECT, INSERT ON studio.auth_sessions TO studio_runtime;
GRANT UPDATE (revoked_at) ON studio.auth_sessions TO studio_runtime;
