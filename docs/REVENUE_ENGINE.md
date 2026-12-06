# Revenue engine MVP

Run `python revenue_engine.py demo --db revenue.sqlite` and `python -m unittest -v test_revenue_engine` with Python 3. No external dependencies. Do not commit runtime SQLite files.

This is a local dry-run foundation, not a deployed revenue service. Rights flags and evidence are fixture inputs, not independent verification. Live publishing is always blocked; costs are not incurred or reserved. No scheduler, retries, real AI, analytics or payments are implemented yet.

Next: integrate the existing architecture with a persistent production queue, atomic budget reservation and reconciliation, rights validation with expiry and platform scope, bounded retries, authorized content sources, generation/rendering, official platform publishing, revenue reconciliation and admin dashboard. Default paid spending limit KRW 0; increase only with owner approval. Digital products and blog adapters follow only after the SNS pipeline is verified. No scraped or unlicensed reposts. Keep secrets outside the repository. Never fabricate revenue metrics.
