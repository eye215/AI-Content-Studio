-- Local FFmpeg output review; separate from provider-specific publication approvals.
CREATE TABLE studio.reel_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  channel_id uuid NOT NULL,
  render_key text NOT NULL CHECK(render_key ~ '^[a-f0-9]{64}$'),
  root_key text NOT NULL CHECK(root_key ~ '^[a-f0-9]{64}$'),
  parent_key text,
  video_hash text NOT NULL CHECK(video_hash ~ '^[a-f0-9]{64}$'),
  policy_id uuid NOT NULL,
  channel_revision integer NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
  state text NOT NULL CHECK(state IN ('approved','changes_requested','superseded')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id),
  UNIQUE(workspace_id,channel_id,render_key),
  UNIQUE(channel_id,parent_key),
  FOREIGN KEY(workspace_id,channel_id) REFERENCES studio.channels(workspace_id,id),
  FOREIGN KEY(workspace_id,channel_id,policy_id) REFERENCES studio.channel_policies(workspace_id,channel_id,id),
  FOREIGN KEY(workspace_id,channel_id,root_key) REFERENCES studio.reel_reviews(workspace_id,channel_id,render_key),
  FOREIGN KEY(workspace_id,channel_id,parent_key) REFERENCES studio.reel_reviews(workspace_id,channel_id,render_key)
);
CREATE TABLE studio.reel_review_events (
  sequence bigint GENERATED ALWAYS AS IDENTITY,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  review_id uuid NOT NULL,
  actor uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('approved','changes_requested','superseded')),
  feedback text NOT NULL DEFAULT '' CHECK(length(feedback) <= 2000),
  snapshot_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(workspace_id,review_id) REFERENCES studio.reel_reviews(workspace_id,id)
);
CREATE INDEX reel_review_channel_idx ON studio.reel_reviews(workspace_id,channel_id);
CREATE INDEX reel_review_events_idx ON studio.reel_review_events(workspace_id,review_id,created_at);
DO $$ DECLARE relation text; BEGIN
 FOREACH relation IN ARRAY ARRAY['reel_reviews','reel_review_events'] LOOP
  EXECUTE format('ALTER TABLE studio.%I ENABLE ROW LEVEL SECURITY',relation);
  EXECUTE format('ALTER TABLE studio.%I FORCE ROW LEVEL SECURITY',relation);
  EXECUTE format('CREATE POLICY tenant_read ON studio.%I FOR SELECT TO studio_runtime USING (workspace_id = NULLIF(current_setting(''studio.workspace_id'',true),'''')::uuid AND studio.is_member(workspace_id))',relation);
  EXECUTE format('CREATE POLICY tenant_insert ON studio.%I FOR INSERT TO studio_runtime WITH CHECK (workspace_id = NULLIF(current_setting(''studio.workspace_id'',true),'''')::uuid AND studio.can_write(workspace_id))',relation);
  EXECUTE format('GRANT SELECT, INSERT ON studio.%I TO studio_runtime',relation);
 END LOOP;
END $$;
CREATE POLICY tenant_update ON studio.reel_reviews FOR UPDATE TO studio_runtime
 USING(workspace_id = NULLIF(current_setting('studio.workspace_id',true),'')::uuid AND studio.can_write(workspace_id))
 WITH CHECK(workspace_id = NULLIF(current_setting('studio.workspace_id',true),'')::uuid AND studio.can_write(workspace_id));
GRANT UPDATE ON studio.reel_reviews TO studio_runtime;
