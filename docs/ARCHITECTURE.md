# Architecture & ERD v0.1
## 구조
Next.js 관리자 웹 + 서버 API, PostgreSQL(Supabase 후보), S3 호환 객체 저장소, Python 또는 Node 워커, FFmpeg + Remotion 렌더러. 초기 로컬 Docker Compose 또는 단일 호스트, 외부 서비스 없이도 fixture로 테스트. 배포 서버/GPU/스토리지 비용 확인 후 운영 결정. API 버전/SDK는 착수 시 공식 문서 검증. 기존 FFmpeg MVP는 가져온 뒤 코드/라이선스/테스트 검증, 새 저장소에 존재한다고 가정하지 않는다.
```mermaid
flowchart TD
 A[Admin Web] --> B[Server API]
 B --> C[(PostgreSQL)]
 B --> D[Job Queue]
 D --> E[Worker]
 E --> F[Discovery / rights / AI adapters]
 E --> G[Remotion / FFmpeg]
 G --> H[Object Storage]
 E --> I[Publisher adapters]
 I --> J[YouTube / Instagram]
 J --> K[Analytics collector]
 K --> C
```
## 데이터 모델 (UUID, UTC timestamp, workspace_id 격리)
| 테이블 | 주요 컬럼 |
|---|---|
| workspaces | id, name, timezone, budget_month_minor, currency |
| memberships | workspace_id, user_id, role |
| channels | id, workspace_id, name, status, active_policy_id |
| channel_policies | id, channel_id, version, concept, audience, language, tone, topics, prohibited_topics, brand_json, cadence_json, review_mode, monetization_json |
| social_accounts | id, workspace_id, provider, external_account_id, handle, status, scope_json, credential_ref, expiry_at |
| channel_accounts | channel_id, social_account_id, enabled, publication_policy_json |
| candidates | id, channel_id, topic, source_url, source_type, score, evidence_json, discovered_at, status, fingerprint |
| media_assets | id, workspace_id, object_key, sha256, source_url, mime, width, height, duration_ms, provenance_json |
| rights_records | id, asset_id, version, state, licensor, evidence_key, commercial_allowed, edit_allowed, redistribution_allowed, platform_scope, territory, expiry_at, attribution, verified_by, verified_at |
| products | id, workspace_id, merchant, external_id, canonical_url, facts_json, verified_at |
| affiliate_links | id, product_id, channel_id, url, verification_status, tracking_key, disclosure |
| contents | id, channel_id, candidate_id, title, state, policy_id, fingerprint |
| content_versions | id, content_id, version, script_json, facts_json, timeline_json, template_version, model_versions_json |
| content_assets | version_id, asset_id, rights_record_id, role, trim_in_ms, trim_out_ms |
| renders | id, version_id, object_key, sha256, duration_ms, width, height, codec_json, status, qc_json |
| approvals | id, render_id, approved_by, decision, policy_hash, manifest_hash, created_at |
| publications | id, render_id, channel_account_id, idempotency_key, status, scheduled_at, remote_id, remote_url, remote_container_id, published_at, error_code, metadata_json |
| metric_snapshots | id, publication_id, provider, metric_name, metric_value, period_start, period_end, observed_at, definition_version |
| revenue_entries | id, workspace_id, channel_id, publication_id nullable, source, source_record_id, amount_minor, currency, status, earned_period, settlement_date, attribution_type, evidence_key |
| cost_entries | id, workspace_id, job_id, amount_minor, currency, status, provider, incurred_at |
| jobs | id, workspace_id, channel_id, type, payload_json, idempotency_key, status, attempt, max_attempts, run_after, lease_until, worker_id, error_code |
| audit_logs | id, workspace_id, actor, action, entity_type, entity_id, redacted_details_json, created_at |
| provider_configs | id, workspace_id, capability, provider, model, credential_ref, enabled, pricing_version, license_evidence |
Constraints: unique(provider, external_account_id, workspace_id), unique(channel_id, version) for policy, unique(content_id, version), unique(publications.idempotency_key), unique(provider, remote_id, account) via account relationship, unique(source, source_record_id, workspace_id) revenue, unique job key. FK and workspace ownership checked on every write. Never cascade-delete financial/published/audit records; use archive/revoke. RLS deny by default; service role only in workers, explicit workspace scoping. Tokens encrypted or managed secret references, no browser exposure. Signed URLs short-lived; publisher access duration sufficient for remote ingestion, revoked after. No public bucket for private originals/evidence. SSRF protections: allowlisted sources, DNS/IP checks and redirect revalidation, file size/type/duration limit, isolated transcoding, no shell interpolation. Secrets never log or enter prompts. Authenticated callbacks with OAuth state/PKCE where supported and exact redirect URI. Key rotation and account disconnect revoke scheduling.
## Job lifecycle
queued → running → succeeded / retry_wait / blocked / failed / cancelled. Lease + heartbeat; SKIP LOCKED claim; bounded exponential backoff. On unknown publish outcome reconcile remote ID before retry. Transactional enqueue/outbox; idempotency at each stage, duplicate schedule key channel/local-date/slot. Budget reservation atomic before external call; release after actual cost reconciliation. Global pause and per-channel/platform pause checked immediately before publish.
## Content state
draft → sourcing → rights_pending → scripting → rendering → qc_pending → review_pending → approved → scheduled → publishing → published / partial_failed / blocked. Approval immutable against hash of rendered bytes, caption, target account, rights and ad disclosure. Editing invalidates approval; revoke/expire rights blocks future publish and raises remediation flag for existing posts. Never silently delete remote posts. Reconcile publication status separately.
## Rendering manifest
JSON schema version, content_version_id, aspect ratio, fps, target duration, clips with asset IDs / trim / crop / speed, audio tracks with gain and license, caption cue times / style, logo / brand / safe area, transition type, source attribution, export settings. All media referenced by verified ID, not arbitrary URL. Validate duration and boundaries. Deterministic render with versioned templates. Output QC: ffprobe, frames sample, loudness/peak, silence, captions overflow, artifact playback. Real-footage coverage and human visual review before publishing. No fabricated product demonstration.
## AI adapter architecture
LLM: plan/script/facts; VLM: shot selection/description; TTS: Korean narration; ASR: optional timing; image/video generation: optional, disabled by default. Adapter contract capability, healthcheck, estimate, license status, run, usage, cancel if supported. Local open models preferred; NVIDIA NIM only when terms and budget allow production use; dev free endpoint is not production entitlement. Unconfigured providers explicit blocked; fixture provider only test. Structured JSON validation, factual evidence links, prompt injection isolation of external text, model/version/provenance recorded.
