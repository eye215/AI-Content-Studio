# Comic studio (read-only first increment)

Existing local Studio login remains in use. No new hosting, dependency, billing, or posting service is required.

Configure the existing server environment only (never commit values):

- `COMIC_SUPABASE_URL`: HTTPS project URL
- `COMIC_SUPABASE_SERVICE_KEY`: legacy service-role JWT for the dedicated comic database (server-only)
- `COMIC_WORKSPACE_ID`: exact authorized existing studio workspace UUID

Restart the server, log in as an administrator in that workspace, then open `/studio/comics`. Verify story and candidate counts against the private database. Check that unauthenticated sessions redirect and other workspaces and roles cannot access the archive. All requests are uncached. No raw personal stories are committed here.

This increment does not write data, change episode order, invoke models, generate images, render video, or publish. Through episode 20, manual Instagram publishing is required. Build and live integration tests remain required before merging.
