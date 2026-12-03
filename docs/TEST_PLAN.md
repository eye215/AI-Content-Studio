# Test and acceptance plan
Use deterministic fixtures, integration tests against local database/renderer, mocked providers, separate opt-in live smoke tests. Never let CI publish publicly or spend. Record test command, result, fixture/commit, and live proof redacted.
| ID | Test | Expected |
|---|---|---|
| T01 | create two different channel policies | separate prompts, branding, sources, account targets |
| T02 | cross-workspace access attempt | denied including direct storage and worker paths |
| T03 | mutate channel policy after approval | approved version unchanged; new version needs review |
| T04 | candidate duplicate search | existing fingerprint reused or flagged |
| T05 | unlicensed/expired source | blocked, reason and evidence request visible |
| T06 | commercial allowed but derivatives or target platform not allowed | blocked |
| T07 | redirect to private IP/oversize/malformed media | import blocked safely |
| T08 | injected instructions in source description | treated as data; no secrets/actions |
| T09 | script invents product claim | factual QC rejects unsupported claim |
| T10 | render valid actual video clips | 1080x1920, 30fps, H.264/AAC, playable 15–35s |
| T11 | audio missing/caption overflow/freeze | QC fails, cannot publish |
| T12 | two templates, Korean narration | manual rubric ≥4 all dimensions |
| T13 | generated illustration masquerades as product demo | review rejects |
| T14 | edit caption or render after approval | approval invalidated |
| T15 | revoked license after scheduling | publish blocked, audit event |
| T16 | repeated cron tick/concurrent worker | single job per slot |
| T17 | provider cost unknown or exceeds zero budget | blocked before call |
| T18 | expired OAuth / wrong remote account | blocked, no auto reconnect or substitute |
| T19 | lost response after upload | reconcile before retry; no duplicate post |
| T20 | YouTube succeeds Instagram fails | per-platform status; retry only failed target |
| T21 | Facebook connected but disabled | no Facebook requests |
| T22 | pause while queued | no publish after pause check |
| T23 | timezone midnight / date range | correct schedule and aggregation |
| T24 | cumulative metric snapshots | latest/delta appropriate, no double count |
| T25 | provider returns no monetization metric | null / unavailable, not zero |
| T26 | duplicate CSV import and invalid currency | dedup; invalid rows rejected with preview |
| T27 | actual vs estimated revenue and cost | separated; correct net totals |
| T28 | token/credential in error payload | redacted from logs/UI |
| T29 | real authorized media → MP4 → approved remote post | actual remote ID, URL and receipt saved |
| T30 | actual published video analytics sync | source, observed_at, metric definition and values visible |
## Release gates
Local demo passes T01–T28 (mock external where necessary). Live MVP additionally T29–T30 with genuine user-authorized account and media. Instagram and YouTube independently marked supported only after verified live publish; public upload subject to provider approval and explicit user consent. No placeholder video can count as a live MVP. Failures documented with severity, reproduction and remediation. P0 blockers: auth leakage, wrong account posting, rights violation, duplicate posts, unexpected cost, incorrect revenue.
