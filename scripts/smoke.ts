import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { openEmbedded } from "../src/server/db/database";
import { migrate } from "../src/server/db/migrations";

// Uses only loopback and a new, empty, disposable DB. Never seeds production outcomes.
const temp = await mkdtemp(join(tmpdir(), "studio-smoke-"));
const dbPath = join(temp, "database");
const db = await openEmbedded(dbPath);
await migrate(db);
await db.close();
const require = createRequire(import.meta.url);
const port = 3187;
const origin = `http://127.0.0.1:${port}`;
const child = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  {
    windowsHide: true,
    shell: false,
    stdio: "ignore",
    env: {
      ...process.env,
      STUDIO_DATABASE: "pglite",
      STUDIO_DEPLOYMENT: "local",
      STUDIO_DATA_DIR: dbPath,
      STUDIO_MONTHLY_BUDGET_MINOR: "0",
      STUDIO_PUBLISH_ENABLED: "false",
      STUDIO_PAID_CALLS_ENABLED: "false",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
);
let spawnError: Error | undefined;
child.on("error", (error) => {
  spawnError = error;
});
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null) throw new Error("SMOKE_SERVER_EXITED");
    try {
      if ((await fetch(`${origin}/api/health`)).ok) {
        ready = true;
        break;
      }
    } catch {
      /* Wait only for this local process. */
    }
    await delay(150);
  }
  assert(ready, "health did not become ready");
  const health = await fetch(`${origin}/api/health`);
  assert.deepEqual(await health.json(), {
    status: "ready",
    phase: 0,
    publishEnabled: false,
  });
  assert.equal(health.headers.get("cache-control"), "no-store");
  const page = await fetch(origin);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  for (const text of [
    "미수집",
    "MVP 인수 기준",
    "게시 OFF",
    "YouTube",
    "Instagram",
  ]) {
    assert(html.includes(text), `missing actual UI text: ${text}`);
  }
  assert(!html.includes("postgresql://"));
  assert.equal(
    (
      await fetch(`${origin}/api/publications`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
    404,
  );
  console.log(
    "PASS: production HTTP page, database readiness, security headers, truthful empty states and no publication endpoint. No external calls.",
  );
} finally {
  if (child.exitCode === null && !spawnError) {
    child.kill();
    await once(child, "exit");
  }
  const absolute = resolve(temp),
    prefix = resolve(tmpdir()) + sep;
  if (
    !absolute.startsWith(prefix) ||
    !basename(absolute).startsWith("studio-smoke-")
  ) {
    console.error("UNSAFE_TEMP_CLEANUP_TARGET: skipped cleanup");
    process.exitCode = 1;
  } else {
    await rm(absolute, { recursive: true, force: true });
  }
}
