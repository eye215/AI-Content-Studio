# Integration specification
All API names/scopes are candidates until verified against current official documentation in Phase 0. No credential in repository. Use mock adapter for CI, never fake production result.
## Internal API (authenticated, workspace scoped)
POST/GET /api/channels; GET/PATCH /api/channels/:id; POST /api/channels/:id/policies; POST /api/channels/:id/discover; GET /api/candidates; POST /api/assets/import; POST /api/assets/:id/rights; POST /api/contents; POST /api/contents/:id/versions; POST /api/versions/:id/render; GET /api/renders/:id; POST /api/renders/:id/approve; POST /api/publications; GET /api/publications/:id; POST /api/publications/:id/reconcile; POST /api/publications/:id/retry; POST /api/publications/:id/cancel; GET /api/metrics; POST /api/metrics/sync; POST /api/revenue/import; GET /api/revenue; GET /api/jobs; POST /api/jobs/:id/cancel; GET /api/providers; POST /api/providers/:id/test; POST /api/connections/:provider/start; GET /api/connections/:provider/callback; DELETE /api/connections/:id.
Mutation uses validated JSON, idempotency key and authenticated actor. Async returns 202 + job ID; errors {code,message,retryable,request_id}. Pagination cursor, ISO UTC timestamps, explicit timezone for scheduling. Approval request render hash + target + caption hash. Publication returns remote ID only after confirmation. No side effects on GET except OAuth callback.
## External contracts
| Provider | Integration | Constraint |
|---|---|---|
| YouTube | Data API videos.insert, videos.list; Analytics reports.query | OAuth upload/read/analytics scopes as required; verify quotas, unverified project private-upload restrictions and audit; revenue requires eligible account and monetary scope |
| Instagram | Instagram API with Instagram Login, media container creation/status/publish, insights | professional account, verified account ID, appropriate business basic/content publishing/insights permissions; app mode/review requirements; verify actual current limits; poll container before publish |
| Upload-Post | optional publisher adapter | verify profile and target identity, monthly quota, no paid upgrade, no Facebook by default |
| TikTok | future Content Posting API | audit/approval and privacy restrictions; P1 only |
| Affiliate | authorized partner report API or CSV | no fabricated affiliate IDs; attribution by confirmed tracking ID, otherwise aggregate; no automatic income assumptions |
| NVIDIA | compatible inference endpoint or local model | validate actual model license, hosting terms, cost and availability; no paid calls by default |
## Source discovery
Official YouTube search metadata, RSS, licensed stock API, manufacturer permission, user-uploaded original. Search results are leads, not authorized downloads. Never bypass DRM, login, or site restrictions. Only ingest sources with approved access and explicit reuse/derivative/commercial/distribution scope. Music, font, imagery rights independently validated. Store evidence privately; expiry enforcement. Manual verification supported.
## Metrics mapping
Store raw provider response privately and normalized per-post metrics. YouTube views/engaged views/watch minutes/subscribers/estimated revenue where available. Instagram views/reach/interactions/watch time where supported for media/account type. Missing values null, not zero. Snapshot timestamp and period explicit; do not sum cumulative daily snapshots. Cross-platform views labeled non-unique, differing definitions. CSV import preview, mapping, currency, duplicate check, validation and rollback on failure; settled vs estimated distinct.
## Official reference entry points
https://developers.google.com/youtube/v3
https://developers.google.com/youtube/analytics
https://developers.facebook.com/docs/instagram-platform/
https://developers.tiktok.com/
https://build.nvidia.com/
https://www.remotion.dev/docs/license
https://support.google.com/youtube/answer/1311392
Implementation must record verified docs date, scopes, quotas, entitlement, request/response fixture and failure cases in provider-specific ADR before enabling production.
