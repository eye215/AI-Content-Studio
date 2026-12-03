-- Run only with the migration owner. Runtime connections use studio_runtime.
CREATE SCHEMA IF NOT EXISTS studio;
REVOKE ALL ON SCHEMA studio FROM PUBLIC;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'studio_runtime') THEN
    CREATE ROLE studio_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
GRANT USAGE ON SCHEMA studio TO studio_runtime;

CREATE TABLE studio.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  timezone text NOT NULL DEFAULT 'Asia/Seoul',
  budget_month_minor bigint NOT NULL DEFAULT 0 CHECK (budget_month_minor >= 0),
  currency text NOT NULL DEFAULT 'KRW' CHECK (currency ~ '^[A-Z]{3}$'),
  paused boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE studio.memberships (
  workspace_id uuid NOT NULL REFERENCES studio.workspaces(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','editor','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,user_id)
);
CREATE INDEX memberships_user_idx ON studio.memberships(user_id,workspace_id);

-- The trusted server obtains actor/workspace from its verified session, never request JSON.
-- Owner must be the migration admin (BYPASSRLS), not the runtime login.
CREATE FUNCTION studio.is_member(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT EXISTS (
   SELECT 1 FROM studio.memberships m
   WHERE m.workspace_id = target
     AND m.user_id = NULLIF(current_setting('studio.user_id', true),'')::uuid
 );
$$;
REVOKE ALL ON FUNCTION studio.is_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION studio.is_member(uuid) TO studio_runtime;
CREATE FUNCTION studio.can_write(target uuid, admin_only boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT EXISTS (SELECT 1 FROM studio.memberships m WHERE m.workspace_id=target
   AND m.user_id=NULLIF(current_setting('studio.user_id',true),'')::uuid
   AND (m.role='admin' OR (NOT admin_only AND m.role='editor')));
$$;
REVOKE ALL ON FUNCTION studio.can_write(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION studio.can_write(uuid,boolean) TO studio_runtime;

CREATE TABLE studio.channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES studio.workspaces(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  active_policy_id uuid,
  publish_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id)
);
CREATE TABLE studio.channel_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  channel_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  concept text NOT NULL,
  audience text NOT NULL,
  language text NOT NULL DEFAULT 'ko',
  tone text NOT NULL,
  topics jsonb NOT NULL DEFAULT '[]',
  prohibited_topics jsonb NOT NULL DEFAULT '[]',
  brand_json jsonb NOT NULL DEFAULT '{}',
  cadence_json jsonb NOT NULL DEFAULT '{}',
  review_mode text NOT NULL DEFAULT 'manual' CHECK (review_mode = 'manual'),
  monetization_json jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id), UNIQUE(channel_id,version), UNIQUE(workspace_id,channel_id,id),
  FOREIGN KEY(workspace_id,channel_id) REFERENCES studio.channels(workspace_id,id) ON DELETE RESTRICT
);
ALTER TABLE studio.channels ADD CONSTRAINT channel_active_policy_fk
  FOREIGN KEY(workspace_id,id,active_policy_id) REFERENCES studio.channel_policies(workspace_id,channel_id,id) ON DELETE RESTRICT;

CREATE TABLE studio.social_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES studio.workspaces(id),
  provider text NOT NULL CHECK (provider IN ('youtube','instagram')),
  external_account_id text NOT NULL, handle text NOT NULL,
  status text NOT NULL DEFAULT 'unverified' CHECK(status IN ('unverified','connected','expired','blocked','revoked')),
  scope_json jsonb NOT NULL DEFAULT '[]', credential_ref text,
  expiry_at timestamptz, identity_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id), UNIQUE(workspace_id,provider,external_account_id)
);
CREATE TABLE studio.channel_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL,
  channel_id uuid NOT NULL, social_account_id uuid NOT NULL,
  enabled boolean NOT NULL DEFAULT false, publication_policy_json jsonb NOT NULL DEFAULT '{}',
  UNIQUE(workspace_id,id), UNIQUE(channel_id,social_account_id),
  FOREIGN KEY(workspace_id,channel_id) REFERENCES studio.channels(workspace_id,id),
  FOREIGN KEY(workspace_id,social_account_id) REFERENCES studio.social_accounts(workspace_id,id)
);
CREATE TABLE studio.candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, channel_id uuid NOT NULL,
  topic text NOT NULL, source_url text NOT NULL, source_type text NOT NULL,
  score numeric, evidence_json jsonb NOT NULL DEFAULT '{}', discovered_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending', fingerprint text NOT NULL,
  UNIQUE(workspace_id,id), UNIQUE(channel_id,fingerprint),
  FOREIGN KEY(workspace_id,channel_id) REFERENCES studio.channels(workspace_id,id)
);
CREATE TABLE studio.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES studio.workspaces(id),
  object_key text NOT NULL, sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'), source_url text,
  mime text NOT NULL, width integer CHECK(width > 0), height integer CHECK(height > 0), duration_ms bigint CHECK(duration_ms > 0),
  provenance_json jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id), UNIQUE(workspace_id,sha256)
);
CREATE TABLE studio.rights_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, asset_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','verified','rejected','expired','revoked')),
  licensor text, evidence_key text, commercial_allowed boolean NOT NULL DEFAULT false,
  edit_allowed boolean NOT NULL DEFAULT false, redistribution_allowed boolean NOT NULL DEFAULT false,
  platform_scope jsonb NOT NULL DEFAULT '[]', territory jsonb NOT NULL DEFAULT '[]',
  expiry_at timestamptz, attribution text, verified_by uuid, verified_at timestamptz,
  UNIQUE(workspace_id,id), UNIQUE(asset_id,version), UNIQUE(workspace_id,asset_id,id),
  CHECK(state <> 'verified' OR (evidence_key IS NOT NULL AND licensor IS NOT NULL AND verified_by IS NOT NULL AND verified_at IS NOT NULL)),
  FOREIGN KEY(workspace_id,asset_id) REFERENCES studio.media_assets(workspace_id,id)
);
CREATE TABLE studio.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES studio.workspaces(id),
  merchant text NOT NULL, external_id text, canonical_url text NOT NULL, facts_json jsonb NOT NULL DEFAULT '{}', verified_at timestamptz,
  UNIQUE(workspace_id,id)
);
CREATE TABLE studio.affiliate_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, product_id uuid NOT NULL, channel_id uuid NOT NULL,
  url text NOT NULL, verification_status text NOT NULL DEFAULT 'pending', tracking_key text, disclosure text,
  UNIQUE(workspace_id,id),
  FOREIGN KEY(workspace_id,product_id) REFERENCES studio.products(workspace_id,id),
  FOREIGN KEY(workspace_id,channel_id) REFERENCES studio.channels(workspace_id,id)
);
CREATE TABLE studio.contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, channel_id uuid NOT NULL, candidate_id uuid,
  title text NOT NULL, state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','sourcing','rights_pending','scripting','rendering','qc_pending','review_pending','approved','scheduled','publishing','published','partial_failed','blocked')),
  policy_id uuid NOT NULL, fingerprint text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id), UNIQUE(channel_id,fingerprint),
  FOREIGN KEY(workspace_id,channel_id) REFERENCES studio.channels(workspace_id,id),
  FOREIGN KEY(workspace_id,candidate_id) REFERENCES studio.candidates(workspace_id,id),
  FOREIGN KEY(workspace_id,channel_id,policy_id) REFERENCES studio.channel_policies(workspace_id,channel_id,id)
);
CREATE TABLE studio.content_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, content_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0), script_json jsonb NOT NULL, facts_json jsonb NOT NULL DEFAULT '{}',
  timeline_json jsonb NOT NULL, template_version text NOT NULL, model_versions_json jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,id), UNIQUE(content_id,version),
  FOREIGN KEY(workspace_id,content_id) REFERENCES studio.contents(workspace_id,id)
);
CREATE TABLE studio.content_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, version_id uuid NOT NULL,
  asset_id uuid NOT NULL, rights_record_id uuid NOT NULL, role text NOT NULL,
  trim_in_ms bigint NOT NULL DEFAULT 0 CHECK(trim_in_ms >= 0), trim_out_ms bigint,
  CHECK(trim_out_ms IS NULL OR trim_out_ms > trim_in_ms), UNIQUE(workspace_id,id),
  FOREIGN KEY(workspace_id,version_id) REFERENCES studio.content_versions(workspace_id,id),
  FOREIGN KEY(workspace_id,asset_id) REFERENCES studio.media_assets(workspace_id,id),
  FOREIGN KEY(workspace_id,asset_id,rights_record_id) REFERENCES studio.rights_records(workspace_id,asset_id,id)
);
CREATE TABLE studio.renders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, version_id uuid NOT NULL,
  object_key text, sha256 text CHECK(sha256 ~ '^[a-f0-9]{64}$'), duration_ms bigint, width integer, height integer,
  codec_json jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','blocked','failed')),
  qc_json jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id),
  CHECK(status <> 'succeeded' OR COALESCE(object_key IS NOT NULL AND sha256 IS NOT NULL AND duration_ms > 0 AND width > 0 AND height > 0, false)),
  FOREIGN KEY(workspace_id,version_id) REFERENCES studio.content_versions(workspace_id,id)
);
CREATE TABLE studio.approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, render_id uuid NOT NULL, approved_by uuid NOT NULL,
  decision text NOT NULL CHECK(decision IN ('approved','rejected','revoked')),
  policy_hash text NOT NULL CHECK(policy_hash ~ '^[a-f0-9]{64}$'),
  manifest_hash text NOT NULL CHECK(manifest_hash ~ '^[a-f0-9]{64}$'), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id),
  FOREIGN KEY(workspace_id,render_id) REFERENCES studio.renders(workspace_id,id)
);
CREATE TABLE studio.publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, render_id uuid NOT NULL,
  channel_account_id uuid NOT NULL, idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'blocked' CHECK(status IN ('blocked','scheduled','uploading','processing','unknown','published','failed','cancelled')),
  scheduled_at timestamptz, remote_id text, remote_url text, remote_container_id text, published_at timestamptz,
  error_code text, metadata_json jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id), UNIQUE(workspace_id,idempotency_key), UNIQUE(channel_account_id,remote_id),
  CHECK(status <> 'published' OR (NULLIF(remote_id,'') IS NOT NULL AND NULLIF(remote_url,'') IS NOT NULL AND published_at IS NOT NULL)),
  FOREIGN KEY(workspace_id,render_id) REFERENCES studio.renders(workspace_id,id),
  FOREIGN KEY(workspace_id,channel_account_id) REFERENCES studio.channel_accounts(workspace_id,id)
);
CREATE TABLE studio.metric_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, publication_id uuid NOT NULL,
  provider text NOT NULL CHECK(provider IN ('youtube','instagram')), metric_name text NOT NULL, metric_value numeric,
  period_start timestamptz NOT NULL, period_end timestamptz NOT NULL, observed_at timestamptz NOT NULL,
  definition_version text NOT NULL, CHECK(period_end >= period_start), UNIQUE(workspace_id,id),
  UNIQUE(publication_id,metric_name,period_start,period_end,observed_at),
  FOREIGN KEY(workspace_id,publication_id) REFERENCES studio.publications(workspace_id,id)
);
CREATE TABLE studio.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES studio.workspaces(id), channel_id uuid,
  type text NOT NULL, payload_json jsonb NOT NULL DEFAULT '{}', idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','retry_wait','blocked','failed','cancelled')),
  attempt integer NOT NULL DEFAULT 0 CHECK(attempt >= 0), max_attempts integer NOT NULL DEFAULT 3 CHECK(max_attempts > 0),
  run_after timestamptz NOT NULL DEFAULT now(), lease_until timestamptz, worker_id text, error_code text,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,id), UNIQUE(workspace_id,idempotency_key),
  FOREIGN KEY(workspace_id,channel_id) REFERENCES studio.channels(workspace_id,id)
);
CREATE INDEX jobs_claim_idx ON studio.jobs(workspace_id,run_after,created_at) WHERE status IN ('queued','retry_wait');
CREATE TABLE studio.revenue_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, channel_id uuid NOT NULL, publication_id uuid,
  source text NOT NULL, source_record_id text NOT NULL, amount_minor bigint,
  currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'), status text NOT NULL CHECK(status IN ('confirmed','estimated','unavailable')),
  earned_period date NOT NULL, settlement_date date, attribution_type text NOT NULL, evidence_key text,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,id), UNIQUE(workspace_id,source,source_record_id),
  CHECK((status = 'unavailable' AND amount_minor IS NULL) OR (status <> 'unavailable' AND amount_minor IS NOT NULL)),
  FOREIGN KEY(workspace_id,channel_id) REFERENCES studio.channels(workspace_id,id),
  FOREIGN KEY(workspace_id,publication_id) REFERENCES studio.publications(workspace_id,id)
);
CREATE TABLE studio.cost_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES studio.workspaces(id), job_id uuid,
  amount_minor bigint, currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
  status text NOT NULL CHECK(status IN ('reserved','confirmed','estimated','unavailable','released')),
  provider text NOT NULL, incurred_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,id),
  CHECK(amount_minor IS NULL OR amount_minor >= 0),
  CHECK(status = 'unavailable' OR amount_minor IS NOT NULL),
  FOREIGN KEY(workspace_id,job_id) REFERENCES studio.jobs(workspace_id,id)
);
CREATE TABLE studio.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES studio.workspaces(id),
  actor uuid NOT NULL, action text NOT NULL, entity_type text NOT NULL, entity_id uuid,
  redacted_details_json jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,id)
);
CREATE INDEX audit_logs_time_idx ON studio.audit_logs(workspace_id,created_at DESC);
CREATE TABLE studio.provider_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES studio.workspaces(id),
  capability text NOT NULL, provider text NOT NULL, model text, credential_ref text,
  enabled boolean NOT NULL DEFAULT false, pricing_version text, license_evidence text,
  UNIQUE(workspace_id,id), UNIQUE(workspace_id,capability,provider)
);

-- Every tenant row is protected, including an unscoped query. No context => no rows.
ALTER TABLE studio.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio.workspaces FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_read ON studio.workspaces FOR SELECT TO studio_runtime
  USING(id = NULLIF(current_setting('studio.workspace_id',true),'')::uuid AND studio.is_member(id));
CREATE POLICY workspace_update ON studio.workspaces FOR UPDATE TO studio_runtime
  USING(id = NULLIF(current_setting('studio.workspace_id',true),'')::uuid AND studio.can_write(id,true))
  WITH CHECK(id = NULLIF(current_setting('studio.workspace_id',true),'')::uuid AND studio.can_write(id,true));
GRANT SELECT, UPDATE ON studio.workspaces TO studio_runtime;

ALTER TABLE studio.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio.memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_read ON studio.memberships FOR SELECT TO studio_runtime
  USING(workspace_id = NULLIF(current_setting('studio.workspace_id',true),'')::uuid
    AND user_id = NULLIF(current_setting('studio.user_id',true),'')::uuid);
GRANT SELECT ON studio.memberships TO studio_runtime;

DO $$ DECLARE relation text; BEGIN
 FOR relation IN SELECT table_name FROM information_schema.tables
   WHERE table_schema = 'studio' AND table_name NOT IN ('workspaces','memberships')
 LOOP
   EXECUTE format('ALTER TABLE studio.%I ENABLE ROW LEVEL SECURITY', relation);
   EXECUTE format('ALTER TABLE studio.%I FORCE ROW LEVEL SECURITY', relation);
   EXECUTE format('CREATE POLICY tenant_read ON studio.%I FOR SELECT TO studio_runtime USING (workspace_id = NULLIF(current_setting(''studio.workspace_id'',true),'''')::uuid AND studio.is_member(workspace_id))', relation);
   EXECUTE format('CREATE POLICY tenant_insert ON studio.%I FOR INSERT TO studio_runtime WITH CHECK (workspace_id = NULLIF(current_setting(''studio.workspace_id'',true),'''')::uuid AND studio.can_write(workspace_id))', relation);
   EXECUTE format('GRANT SELECT, INSERT ON studio.%I TO studio_runtime', relation);
   IF relation NOT IN ('channel_policies','content_versions','approvals','metric_snapshots','audit_logs','revenue_entries','cost_entries') THEN
     EXECUTE format('GRANT UPDATE ON studio.%I TO studio_runtime', relation);
     EXECUTE format('CREATE POLICY tenant_update ON studio.%I FOR UPDATE TO studio_runtime USING (workspace_id = NULLIF(current_setting(''studio.workspace_id'',true),'''')::uuid AND studio.can_write(workspace_id)) WITH CHECK (workspace_id = NULLIF(current_setting(''studio.workspace_id'',true),'''')::uuid AND studio.can_write(workspace_id))', relation);
   END IF;
 END LOOP;
END $$;
-- No DELETE, TRUNCATE, ownership, role creation or membership writes for runtime.
-- Index the leading tenant key and all foreign-key columns, including optional relations.
DO $$ DECLARE relation record; columns_sql text; BEGIN
 FOR relation IN SELECT c.conrelid, c.conname, c.conkey FROM pg_constraint c
   JOIN pg_namespace n ON n.oid = c.connamespace
   WHERE n.nspname = 'studio' AND c.contype = 'f'
 LOOP
   SELECT string_agg(quote_ident(a.attname), ',' ORDER BY u.ordinality) INTO columns_sql
   FROM unnest(relation.conkey) WITH ORDINALITY u(attnum,ordinality)
   JOIN pg_attribute a ON a.attrelid=relation.conrelid AND a.attnum=u.attnum;
   EXECUTE format('CREATE INDEX %I ON %s (%s)', 'fk_' || left(md5(relation.conname || relation.conrelid::text),20), relation.conrelid::regclass, columns_sql);
 END LOOP;
END $$;
