import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readOwner } from "../src/server/auth/owner";
import { listChannels } from "../src/server/channels";
import { getDatabase, withWorkspace } from "../src/server/db/database";
import {
  InstatoonClient,
  readInstatoonConfig,
} from "../src/server/instatoon/client";
import {
  formatEpisodePost,
  planSchema,
  renderToon,
} from "../src/server/instatoon/production";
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
  folder = ".local/instatoon-ai",
  output = resolve(process.argv[2] || "artifacts/instatoon-episodes");
await mkdir(output, { recursive: true, mode: 0o700 });
const db = await getDatabase();
try {
  const channels = await withWorkspace(db, identity, listChannels),
    channel = channels.find((c) => c.name === "다 잘하고 싶은데요");
  if (!channel) throw Error("INSTATOON_CHANNEL_REQUIRED");
  const episodes = (await client.list(identity, "episodes")).rows
    .filter((e) => [0, 1, 2].includes(Number(e.fields.episode_no)))
    .sort((a, b) => Number(a.fields.episode_no) - Number(b.fields.episode_no));
  if (
    episodes.length !== 3 ||
    episodes.some((e, i) => e.fields.episode_no !== i)
  )
    throw Error("CONFIRMED_EPISODES_REQUIRED");
  const ids = episodes.map((e) => e.id);
  const receipts = [];
  for (const id of ids) {
    const draft = JSON.parse(
      await readFile(join(folder, `${id}-reviewed.json`), "utf8"),
    );
    if (draft.status !== "generated" || !draft.editorialReview?.reviewed)
      throw Error("REVIEWED_STORYBOARD_REQUIRED");
    let post: Record<string, unknown> | undefined;
    try {
      post = JSON.parse(
        await readFile(join(folder, `${id}-post.json`), "utf8"),
      );
    } catch {}
    if (post?.status !== "generated") {
      const r = await client.request(identity, "/instatoon/production", {
        method: "POST",
        diagnostic: true,
        production: true,
        body: JSON.stringify({
          action: "post",
          episodeId: id,
          captions: draft.storyboard.scenes.map(
            (s: { caption: string }) => s.caption,
          ),
        }),
      });
      post = r.value as Record<string, unknown>;
      await writeFile(
        join(folder, `${id}-post.json`),
        JSON.stringify(post, null, 2),
        { mode: 0o600 },
      );
    }
    if (post.status !== "generated" || typeof post.post !== "string")
      throw Error(`POST_${String(post.status)}`);
    const plan = planSchema.parse({
      version: 1,
      episodeId: id,
      episodeNo: draft.episode.episode_no,
      title: draft.episode.title,
      synopsis: draft.episode.synopsis,
      character: {
        id: draft.character.id,
        name: draft.character.name,
        style: draft.character.style,
      },
      scenes: draft.storyboard.scenes,
      post: formatEpisodePost(
        draft.episode.episode_no,
        draft.episode.title,
        post.post,
        String(draft.character.style.series || ""),
        draft.character.name,
      ),
      origin: "nvidia",
    });
    const cachePath = join(folder, `${id}-render.json`);
    let cached:
      | { plan: string; receipt: Awaited<ReturnType<typeof renderToon>> }
      | undefined;
    try {
      cached = JSON.parse(await readFile(cachePath, "utf8"));
    } catch {}
    const receipt =
      cached?.plan === JSON.stringify(plan)
        ? cached.receipt
        : await renderToon(plan, identity.workspaceId, channel.id);
    await writeFile(
      cachePath,
      JSON.stringify({ plan: JSON.stringify(plan), receipt }),
      { mode: 0o600 },
    );
    await loadReviewArtifact(identity.workspaceId, channel.id, receipt.id);
    const rendered = join(
        "private/reels",
        identity.workspaceId,
        channel.id,
        receipt.id,
      ),
      prefix = `EP${String(plan.episodeNo).padStart(2, "0")}`;
    for (const [src, suffix] of [
      ["video.mp4", ".mp4"],
      ["post.txt", "-caption.txt"],
      ["cover.jpg", "-cover.jpg"],
      ["manifest.json", "-storyboard.json"],
    ])
      await copyFile(join(rendered, src), join(output, prefix + suffix));
    await writeFile(
      join(rendered, "generation-provenance.json"),
      JSON.stringify(
        {
          storyboardModel: draft.model,
          postModel: post.model,
          editorialReview: draft.editorialReview,
          artwork: "built-in-vector",
          cosmosStatus: "provider_404",
          autoPublished: false,
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
    receipts.push({ ...receipt, outputPrefix: join(output, prefix) });
    console.log(
      JSON.stringify({
        episode: plan.episodeNo,
        status: receipt.status,
        durationMs: receipt.durationMs,
        path: join(output, `${prefix}.mp4`),
        artwork: receipt.artwork,
      }),
    );
  }
  await writeFile(
    join(output, "receipts.json"),
    JSON.stringify(receipts, null, 2),
    { mode: 0o600 },
  );
} finally {
  await db.close();
}
