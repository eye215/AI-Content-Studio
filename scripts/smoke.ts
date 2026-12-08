import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { channelPresets } from "../src/domain/channel";
import { newOwner, provisionWorkspace } from "../src/server/auth/owner";
import { openEmbedded } from "../src/server/db/database";
import { migrate } from "../src/server/db/migrations";
import { reelSchema } from "../src/server/reels/manifest";
import { renderReel } from "../src/server/reels/render";

// Uses only loopback and a new, empty, disposable DB. Never seeds production outcomes.
const temp = await mkdtemp(join(tmpdir(), "studio-smoke-"));
const dbPath = join(temp, "database");
const db = await openEmbedded(dbPath);
await migrate(db);
const password = randomBytes(24).toString("base64url");
const owner = await newOwner(password);
await provisionWorkspace(db, owner, "HTTP smoke workspace");
const authDir = join(temp, "auth");
await mkdir(authDir, { mode: 0o700 });
await writeFile(join(authDir, "owner.json"), JSON.stringify(owner), {
  mode: 0o600,
});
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
      STUDIO_AUTH_DIR: authDir,
      STUDIO_ORIGIN: origin,
      STUDIO_SESSION_SECRET: randomBytes(32).toString("base64url"),
      STUDIO_MONTHLY_BUDGET_MINOR: "0",
      STUDIO_PUBLISH_ENABLED: "false",
      STUDIO_PAID_CALLS_ENABLED: "false",
      NEXT_TELEMETRY_DISABLED: "1",
      UPLOAD_POST_API_KEY: "",
      YOUTUBE_API_KEY: "",
      INSTATOON_SUPABASE_SERVER_KEY: "",
      INSTATOON_SUPABASE_BRIDGE_TOKEN: "",
      INSTATOON_WORKSPACE_ID: "",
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
    phase: 1,
    publishEnabled: false,
  });
  assert.equal(health.headers.get("cache-control"), "no-store");
  const toonAnonymous = await fetch(`${origin}/api/instatoon/production`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "test" }),
  });
  assert.equal(toonAnonymous.status, 401);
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
    (await fetch(`${origin}/studio`, { redirect: "manual" })).status,
    307,
  );
  assert.equal((await fetch(`${origin}/api/auth/session`)).status, 401);
  const login = (value: string, withOrigin = true) =>
    fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(withOrigin ? { Origin: origin } : {}),
      },
      body: JSON.stringify({ password: value }),
    });
  assert.equal((await login(password, false)).status, 403);
  assert.equal((await login(`${password}wrong`)).status, 401);
  const signedIn = await login(password);
  assert.equal(signedIn.status, 200);
  const setCookie = signedIn.headers.get("set-cookie") ?? "";
  assert(/httponly/i.test(setCookie) && /samesite=strict/i.test(setCookie));
  const cookie = setCookie.split(";")[0];
  const session = await fetch(`${origin}/api/auth/session`, {
    headers: { Cookie: cookie },
  });
  assert.equal(session.status, 200);
  assert.equal((await session.json()).workspace.name, "HTTP smoke workspace");
  const privatePage = await fetch(`${origin}/studio`, {
    headers: { Cookie: cookie },
    redirect: "manual",
  });
  assert.equal(privatePage.status, 200);
  const privateHtml = await privatePage.text();
  assert(
    privateHtml.includes("HTTP smoke workspace"),
    `workspace absent; headings: ${privateHtml.match(/<h[12][^>]*>.*?<\/h[12]>/g)?.join(" | ")}`,
  );
  assert.equal((await fetch(`${origin}/api/channels`)).status, 401);
  assert.equal((await fetch(`${origin}/api/instatoon`)).status, 401);
  assert.equal(
    (await fetch(`${origin}/studio/instatoon`, { redirect: "manual" })).status,
    307,
  );
  const headers = {
    Cookie: cookie,
    Origin: origin,
    "Content-Type": "application/json",
  };
  const instatoon = await fetch(`${origin}/studio/instatoon`, {
    headers: { Cookie: cookie },
  });
  assert.equal(instatoon.status, 200);
  const instatoonHtml = await instatoon.text();
  assert(instatoonHtml.includes("다 잘하고 싶은데요"));
  assert(instatoonHtml.includes("실제 데이터 연결 대기"));
  assert(!instatoonHtml.includes("조회 결과 66개"));
  const missingInstatoon = await fetch(`${origin}/api/instatoon`, {
    headers: { Cookie: cookie },
  });
  assert.equal(missingInstatoon.status, 503);
  assert.equal(
    (await missingInstatoon.json()).error.code,
    "INSTATOON_NOT_CONFIGURED",
  );
  assert.equal(
    (await fetch(`${origin}/api/instatoon`, { method: "DELETE", headers }))
      .status,
    405,
  );
  assert.equal(
    (
      await fetch(`${origin}/api/instatoon/diagnostics`, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: "fake-model" }),
      })
    ).status,
    403,
  );
  const saved = [];
  for (const preset of channelPresets) {
    const result = await fetch(`${origin}/api/channels`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: preset.name, policy: preset.policy }),
    });
    assert.equal(result.status, 201);
    const { channel } = await result.json();
    assert.equal(channel.publishEnabled, false);
    assert.deepEqual(channel.activePolicy.policy, preset.policy);
    saved.push(channel);
  }
  const list = await fetch(`${origin}/api/channels`, {
    headers: { Cookie: cookie },
  });
  assert.equal((await list.json()).channels.length, 2);
  const id = saved[0].id;
  assert.equal((await fetch(`${origin}/api/connections`)).status, 401);
  assert.equal(
    (await fetch(`${origin}/api/connections`, { headers: { Cookie: cookie } }))
      .status,
    503,
  );
  assert.equal(
    (await fetch(`${origin}/api/channels/${id}/recommendations`)).status,
    401,
  );
  assert.equal(
    (
      await fetch(`${origin}/api/channels/${id}/recommendations`, {
        headers: { Cookie: cookie },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await fetch(`${origin}/api/channels/${id}/recommendations`, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ ccOnly: true }),
      })
    ).status,
    403,
  );
  const missingKey = await fetch(
    `${origin}/api/channels/${id}/recommendations`,
    { method: "POST", headers, body: JSON.stringify({ ccOnly: true }) },
  );
  assert.equal(missingKey.status, 503);
  assert.equal((await missingKey.json()).error.code, "YOUTUBE_API_KEY_MISSING");
  const operations = await fetch(`${origin}/studio/operations`, {
    headers: { Cookie: cookie },
  });
  assert.equal(operations.status, 200);
  assert((await operations.text()).includes("인기 영상 분석"));

  assert.equal(
    (
      await fetch(`${origin}/api/channels/${id}`, {
        method: "PATCH",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: 1, name: "CSRF rejected" }),
      })
    ).status,
    403,
  );
  const revised = await fetch(`${origin}/api/channels/${id}/policies`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      expectedRevision: 1,
      policy: {
        ...channelPresets[0].policy,
        tone: "검증한 설명만 간결하게 전달합니다.",
      },
    }),
  });
  assert.equal(revised.status, 201);
  assert.equal((await revised.json()).channel.activePolicy.version, 2);
  assert.equal(
    (
      await fetch(`${origin}/api/channels/${id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ expectedRevision: 1, name: "Stale edit" }),
      })
    ).status,
    409,
  );
  const detail = await fetch(`${origin}/api/channels/${id}`, {
    headers: { Cookie: cookie },
  });
  const details = await detail.json();
  assert.equal(details.history.length, 2);
  assert(
    details.accounts.every(
      (a: { state: string; publishEnabled: boolean }) =>
        a.state === "not_connected" && !a.publishEnabled,
    ),
  );
  assert.equal(
    (await fetch(`${origin}/api/channels/${id}`, { method: "DELETE", headers }))
      .status,
    405,
  );
  const reelId = "a".repeat(64);
  const mediaUrl = `${origin}/api/reels/${id}/${reelId}`;
  assert.equal((await fetch(mediaUrl)).status, 401);
  assert.equal(
    (await fetch(`${origin}/studio/reels`, { redirect: "manual" })).status,
    307,
  );
  const library = join(
    process.cwd(),
    "private/reels",
    owner.workspaceId,
    id,
    reelId,
  );
  await mkdir(library, { recursive: true });
  await writeFile(join(library, "video.mp4"), Buffer.from("range-test-only"));
  const rangeResponse = await fetch(mediaUrl, {
    headers: { Cookie: cookie, Range: "bytes=0-4" },
  });
  assert.equal(rangeResponse.status, 206);
  assert.equal(await rangeResponse.text(), "range");
  assert.equal(
    (
      await fetch(mediaUrl, {
        headers: { Cookie: cookie, Range: "bytes=100-" },
      })
    ).status,
    416,
  );
  assert.equal(
    (
      await fetch(`${origin}/api/reels/${randomUUID()}/${reelId}`, {
        headers: { Cookie: cookie },
      })
    ).status,
    404,
  );
  const reviewUrl = `${mediaUrl}/review`;
  assert.equal((await fetch(reviewUrl)).status, 401);
  assert.equal(
    (
      await fetch(reviewUrl, {
        method: "POST",
        headers: { ...headers, Origin: "https://wrong.example" },
        body: JSON.stringify({
          action: "approve",
          watched: true,
          expectedRevision: 0,
        }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(reviewUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "approve",
          watched: true,
          expectedRevision: 0,
        }),
      })
    ).status,
    409,
  );
  if (process.env.REEL_PLAYBACK === "1") {
    const regression = resolve("artifacts/reel-regression");
    const m = reelSchema.parse(
      JSON.parse(await readFile(join(regression, "manifest.json"), "utf8")),
    );
    m.workspaceId = owner.workspaceId;
    m.channelId = id;
    m.source.file.path = "source.media";
    m.narration.file.path = "voice.media";
    m.source.rights.evidence.path = "source-rights";
    m.narration.rights.evidence.path = "voice-rights";
    if (m.source.match) m.source.match.evidence.path = "product-match";
    const first = await renderReel(m, regression, resolve("private/reels"));
    const { chromium } = require("playwright");
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
      headless: true,
      args: ["--no-sandbox"],
    });
    try {
      const context = await browser.newContext({
        viewport: { width: 1200, height: 900 },
      });
      const split = cookie.indexOf("=");
      await context.addCookies([
        {
          name: cookie.slice(0, split),
          value: cookie.slice(split + 1),
          url: origin,
        },
      ]);
      const tab = await context.newPage();
      await tab.goto(`${origin}/studio/reels`);
      await tab.locator("video").evaluate(async (video: HTMLVideoElement) => {
        video.muted = true;
        await video.play();
      });
      await tab.waitForFunction(() => {
        const video = document.querySelector("video");
        return (
          video &&
          video.currentTime > 1 &&
          video.videoWidth === 1080 &&
          video.videoHeight === 1920
        );
      });
      await tab.locator("video").evaluate((video: HTMLVideoElement) => {
        video.pause();
        video.currentTime = 8;
      });
      await tab.waitForFunction(() => {
        const video = document.querySelector("video");
        return video && !video.seeking && video.currentTime >= 8;
      });
      await mkdir("artifacts/reel-regression", { recursive: true });
      await tab.screenshot({
        path: "artifacts/reel-regression/player.png",
        fullPage: true,
      });
      await tab.getByLabel("어떻게 바꿀까요?").fill("앞부분 제목을 바꿔줘");
      await tab.getByRole("button", { name: "수정 요청", exact: true }).click();
      await tab
        .getByRole("status")
        .filter({ hasText: "수정 요청을 저장했어요" })
        .waitFor();
      await tab
        .getByRole("button", { name: "이 영상 승인", exact: true })
        .waitFor({ state: "detached" });
      const revised = await renderReel(
        { ...m, revisionOf: first.id, title: "수정본 회귀 검사" },
        regression,
        resolve("private/reels"),
      );
      await tab.reload();
      const revisedCard = tab.locator("article").filter({
        has: tab.getByRole("heading", {
          name: "수정본 회귀 검사",
          exact: true,
        }),
      });
      await revisedCard.getByRole("checkbox").check();
      await revisedCard
        .getByRole("button", { name: "이 영상 승인", exact: true })
        .click();
      await revisedCard
        .getByRole("status")
        .filter({ hasText: "승인을 저장했어요" })
        .waitFor();
      await tab.getByText(/처음 3개 중 1개 승인/).waitFor();
      const historyResponse = await fetch(
        `${origin}/api/reels/${id}/${revised.id}/review`,
        { headers: { Cookie: cookie } },
      );
      assert.equal(historyResponse.status, 200);
      assert.deepEqual(
        (await historyResponse.json()).map((e: { action: string }) => e.action),
        ["changes_requested", "superseded", "approved"],
      );
      await tab.screenshot({
        path: "artifacts/reel-regression/review.png",
        fullPage: true,
      });
      await tab.goto(`${origin}/studio/operations`);
      await tab.getByRole("button", { name: "연결 계정 확인" }).click();
      await tab
        .getByRole("status")
        .filter({ hasText: "사이트 서버의 Upload-Post" })
        .waitFor();
      await tab.screenshot({
        path: "artifacts/reel-regression/operations.png",
        fullPage: true,
      });
      console.log(
        "PASS: Chromium playback/seek, feedback, actual revised FFmpeg MP4, re-approval and 1/3 progress. Synthetic engineering fixtures only.",
      );
    } finally {
      await browser.close();
    }
  }
  await rm(join(process.cwd(), "private/reels", owner.workspaceId), {
    recursive: true,
    force: true,
  });
  const rendered = await fetch(`${origin}/studio`, {
    headers: { Cookie: cookie },
  });
  const renderedHtml = await rendered.text();
  for (const preset of channelPresets)
    assert(renderedHtml.includes(preset.name));
  assert.equal(
    (
      await fetch(`${origin}/api/auth/logout`, {
        method: "POST",
        headers: { Cookie: cookie },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(`${origin}/api/auth/logout`, {
        method: "POST",
        headers: { Cookie: cookie, Origin: origin },
      })
    ).status,
    200,
  );
  assert.equal(
    (await fetch(`${origin}/api/auth/session`, { headers: { Cookie: cookie } }))
      .status,
    401,
  );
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
    "PASS: production HTTP login, two persisted channel concepts, protected rendered UI, policy history/conflict, Origin rejection, no deletion/publication endpoint, logout/replay rejection. No external calls.",
  );
} finally {
  if (child.exitCode === null && !spawnError) {
    child.kill();
    await once(child, "exit");
  }
  await rm(join(process.cwd(), "private/reels", owner.workspaceId), {
    recursive: true,
    force: true,
  });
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
