import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readOwner } from "../src/server/auth/owner";
import {
  InstatoonClient,
  readInstatoonConfig,
} from "../src/server/instatoon/client";
import { mediaCommand } from "../src/server/reels/render";
import { loadReviewArtifact } from "../src/server/reels/review-artifact";

try {
  process.loadEnvFile(".env.local");
} catch {}
const owner = await readOwner(),
  config = readInstatoonConfig();
if (!owner || !config) throw Error("NOT_CONFIGURED");
const identity = {
    ...owner,
    role: "admin" as const,
    sessionId: crypto.randomUUID(),
  },
  client = new InstatoonClient(config),
  output = resolve(process.argv[2] || "artifacts/instatoon-episodes");
const receipts = JSON.parse(
  await readFile(join(output, "receipts.json"), "utf8"),
);
for (const r of receipts) {
  const artifact = await loadReviewArtifact(
    identity.workspaceId,
    r.channelId,
    r.id,
  );
  const dir = join("private/reels", identity.workspaceId, r.channelId, r.id),
    m = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
    temp = join(dir, "quality");
  await mkdir(temp, { recursive: true, mode: 0o700 });
  const indices = [
      0,
      Math.floor(m.plan.scenes.length / 2),
      m.plan.scenes.length - 1,
    ],
    raw: string[] = [],
    frames: string[] = [];
  for (let k = 0; k < indices.length; k++) {
    const a = join(temp, `art-${k}.jpg`),
      b = join(temp, `frame-${k}.jpg`);
    await mediaCommand("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-i",
      join(dir, m.files[indices[k]].name),
      "-frames:v",
      "1",
      "-vf",
      "scale=540:960",
      "-y",
      a,
    ]);
    await mediaCommand("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-ss",
      String(indices[k] * 3 + 0.2),
      "-i",
      join(dir, "video.mp4"),
      "-frames:v",
      "1",
      "-vf",
      "scale=540:960",
      "-y",
      b,
    ]);
    raw.push(
      `data:image/jpeg;base64,${(await readFile(a)).toString("base64")}`,
    );
    frames.push(
      `data:image/jpeg;base64,${(await readFile(b)).toString("base64")}`,
    );
  }
  for (const [action, images] of [
    ["character_qc", raw],
    ["video_qc", frames],
  ] as const) {
    const path = join(temp, `${action}.json`);
    let result: Record<string, unknown> | undefined;
    try {
      result = JSON.parse(await readFile(path, "utf8"));
    } catch {}
    if (
      result?.status !== "reviewed" ||
      result.videoHash !== artifact.videoHash ||
      result.renderKey !== artifact.renderKey
    ) {
      const response = await client.request(identity, "/instatoon/production", {
        method: "POST",
        diagnostic: true,
        production: true,
        body: JSON.stringify({
          action,
          episodeId: m.plan.episodeId,
          images,
          contexts: indices.map((i) => m.plan.scenes[i].imagePrompt),
          captions: m.plan.scenes.map((s: { caption: string }) => s.caption),
        }),
      });
      result = {
        ...(response.value as Record<string, unknown>),
        videoHash: artifact.videoHash,
        renderKey: artifact.renderKey,
        sampledSceneIndices: indices,
        reviewedAt: new Date().toISOString(),
      };
      await writeFile(path, JSON.stringify(result, null, 2), { mode: 0o600 });
    }
    await writeFile(
      join(
        output,
        `EP${String(m.plan.episodeNo).padStart(2, "0")}-${action}.json`,
      ),
      JSON.stringify(result, null, 2),
      { mode: 0o600 },
    );
    console.log(
      JSON.stringify({ episode: m.plan.episodeNo, action, ...result }),
    );
  }
}
