import { readOwner } from "../auth/owner";
import {
  type SqlTransaction,
  withDatabase,
  withWorkspace,
} from "../db/database";
import { StudioError } from "../errors";
import {
  brandMusic,
  brandPolicy,
  isBubbleScript,
  scriptSchema,
  type Timeline,
} from "./studio";

/** The renderer acts for the single owner workspace, after OIDC verification. */
export async function asOwner<T>(fn: (tx: SqlTransaction) => Promise<T>) {
  const owner = await readOwner();
  if (!owner) throw new StudioError("AUTH_NOT_CONFIGURED");
  return withDatabase((db) =>
    withWorkspace(
      db,
      { userId: owner.userId, workspaceId: owner.workspaceId },
      fn,
    ),
  );
}

const LEASE_MINUTES = 25;
export async function claimRenderJob(tx: SqlTransaction, worker: string) {
  // Expired leases (crashed runners) become claimable again.
  const job = await tx.query<{
    id: string;
    payload_json: { renderId: string; versionId: string; contentId: string };
    attempt: number;
  }>(
    `UPDATE studio.jobs SET status = 'running', attempt = attempt + 1, worker_id = $1,
       lease_until = now() + make_interval(mins => ${LEASE_MINUTES})
     WHERE id = (
       SELECT id FROM studio.jobs
       WHERE type = 'render' AND attempt < max_attempts AND run_after <= now()
         AND (status IN ('queued','retry_wait') OR (status = 'running' AND lease_until < now()))
       ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING id, payload_json, attempt`,
    [worker.slice(0, 120)],
  );
  const row = job.rows[0];
  if (!row) return null;
  const { renderId, versionId, contentId } = row.payload_json;
  await tx.query("UPDATE studio.renders SET status = 'running' WHERE id = $1", [
    renderId,
  ]);
  const v = await tx.query<{
    script_json: unknown;
    timeline_json: Timeline;
    channel_id: string;
  }>(
    `SELECT v.script_json, v.timeline_json, c.channel_id FROM studio.content_versions v
     JOIN studio.contents c ON c.id = v.content_id WHERE v.id = $1`,
    [versionId],
  );
  const version = v.rows[0];
  const script = scriptSchema.safeParse(version?.script_json);
  if (!version || !script.success)
    throw new StudioError("RENDER_INPUT_INVALID");
  const bubbles = isBubbleScript(script.data);
  const music = bubbles
    ? await brandMusic(tx, version.channel_id, script.data.episode ?? 1)
    : null;
  if (bubbles ? !music : !version.timeline_json.voice)
    throw new StudioError("RENDER_INPUT_INVALID");
  const policy = await brandPolicy(tx, version.channel_id);
  const production = (policy.brand.production_policy ?? {}) as Record<
    string,
    unknown
  >;
  return {
    jobId: row.id,
    renderId,
    contentId,
    attempt: row.attempt,
    brand: {
      name: policy.name,
      color: String(policy.brand.color ?? "#315b86"),
      subtitle: production.subtitle_style ?? null,
    },
    // "toon": speech bubbles + EP/time badges over each panel, music bed.
    format: bubbles ? ("toon" as const) : ("narrated" as const),
    episode: script.data.episode ?? null,
    title: script.data.title,
    hookKeyword: script.data.hookKeyword,
    scenes: script.data.scenes.map((s, i) => ({
      no: i + 1,
      caption: s.caption,
      narration: s.narration,
      badge: s.badge,
      imageAssetId: version.timeline_json.images[String(i + 1)],
    })),
    voice: version.timeline_json.voice ?? null,
    music: music ? { assetId: music } : null,
    output: { width: 1080, height: 1920, fps: 30 },
  };
}
export type RenderJob = NonNullable<Awaited<ReturnType<typeof claimRenderJob>>>;

async function runningJob(tx: SqlTransaction, jobId: string, renderId: string) {
  const r = await tx.query<{ content_id: string }>(
    `SELECT payload_json->>'contentId' AS content_id FROM studio.jobs
     WHERE id = $1 AND status = 'running' AND payload_json->>'renderId' = $2`,
    [jobId, renderId],
  );
  if (!r.rows[0]) throw new StudioError("CONFLICT");
  return r.rows[0].content_id;
}
export async function completeRender(
  tx: SqlTransaction,
  input: {
    jobId: string;
    renderId: string;
    key: string;
    sha256: string;
    durationMs: number;
    width: number;
    height: number;
    coverKey?: string;
  },
) {
  const contentId = await runningJob(tx, input.jobId, input.renderId);
  await tx.query(
    `UPDATE studio.renders SET status = 'succeeded', object_key = $2, sha256 = $3,
       duration_ms = $4, width = $5, height = $6, qc_json = $7 WHERE id = $1`,
    [
      input.renderId,
      input.key,
      input.sha256,
      input.durationMs,
      input.width,
      input.height,
      JSON.stringify({ cover: input.coverKey ?? null }),
    ],
  );
  await tx.query(
    "UPDATE studio.jobs SET status = 'succeeded', lease_until = NULL, error_code = NULL WHERE id = $1",
    [input.jobId],
  );
  await tx.query(
    "UPDATE studio.contents SET state = 'review_pending' WHERE id = $1",
    [contentId],
  );
}
export async function failRender(
  tx: SqlTransaction,
  jobId: string,
  renderId: string,
  code: string,
) {
  const contentId = await runningJob(tx, jobId, renderId);
  const safe = /^[A-Z0-9_]{1,60}$/.test(code) ? code : "RENDER_FAILED";
  const j = await tx.query<{ attempt: number; max_attempts: number }>(
    "SELECT attempt, max_attempts FROM studio.jobs WHERE id = $1",
    [jobId],
  );
  const final = (j.rows[0]?.attempt ?? 99) >= (j.rows[0]?.max_attempts ?? 0);
  await tx.query(
    `UPDATE studio.jobs SET status = $2, error_code = $3, lease_until = NULL,
       run_after = now() + interval '2 minutes' WHERE id = $1`,
    [jobId, final ? "failed" : "retry_wait", safe],
  );
  await tx.query(
    "UPDATE studio.renders SET status = $2, qc_json = $3 WHERE id = $1",
    [renderId, final ? "failed" : "queued", JSON.stringify({ error: safe })],
  );
  if (final)
    await tx.query(
      "UPDATE studio.contents SET state = 'blocked' WHERE id = $1",
      [contentId],
    );
}
