import { requireWrite, type SessionIdentity } from "./auth/session";
import { getChannel } from "./channels";
import type { SqlTransaction } from "./db/database";
import { StudioError } from "./errors";
import { type Observation, recommend, type Video } from "./recommendations";
export async function reserveResearch(
  tx: SqlTransaction,
  identity: SessionIdentity,
  channelId: string,
) {
  requireWrite(identity);
  const channel = await getChannel(tx, channelId);
  if (channel.status === "archived" || !channel.activePolicy)
    throw new StudioError("CONFLICT");
  await tx.query("SELECT id FROM studio.workspaces WHERE id=$1 FOR UPDATE", [
    identity.workspaceId,
  ]);
  const count = await tx.query<{ count: string }>(
    "SELECT count(*)::text AS count FROM studio.jobs WHERE workspace_id=$1 AND type='youtube_research' AND created_at>now()-interval '24 hours'",
    [identity.workspaceId],
  );
  if (Number(count.rows[0].count) >= 5)
    throw new StudioError("RESEARCH_DAILY_LIMIT");
  const active = await tx.query(
    "SELECT id FROM studio.jobs WHERE channel_id=$1 AND type='youtube_research' AND created_at>now()-interval '1 minute'",
    [channelId],
  );
  if (active.rows.length) throw new StudioError("RESEARCH_COOLDOWN");
  const job = await tx.query<{ id: string }>(
    "INSERT INTO studio.jobs(workspace_id,channel_id,type,idempotency_key,status,payload_json) VALUES($1,$2,'youtube_research',gen_random_uuid()::text,'running',$3::jsonb) RETURNING id",
    [
      identity.workspaceId,
      channelId,
      JSON.stringify({ policyId: channel.activePolicy.id }),
    ],
  );
  return {
    jobId: job.rows[0].id,
    policy: channel.activePolicy.policy,
    policyId: channel.activePolicy.id,
  };
}
export async function saveResearch(
  tx: SqlTransaction,
  identity: SessionIdentity,
  channelId: string,
  jobId: string,
  policyId: string,
  videos: Video[],
) {
  requireWrite(identity);
  await tx.query("SELECT id FROM studio.channels WHERE id=$1 FOR UPDATE", [
    channelId,
  ]);
  const channel = await getChannel(tx, channelId);
  if (channel.status === "archived" || channel.activePolicy?.id !== policyId)
    throw new StudioError("CONFLICT");
  const result = [];
  for (const video of videos) {
    const prior = await tx.query<{ evidence: Observation }>(
      "SELECT evidence_json AS evidence FROM studio.candidates WHERE channel_id=$1 AND fingerprint=$2",
      [channelId, `youtube:${video.id}`],
    );
    const item = recommend(
      video,
      channel.activePolicy.policy,
      new Date(),
      prior.rows[0]?.evidence,
    );
    if (!item.matchedTopics.length || item.prohibitedMatches.length) continue;
    await tx.query(
      "INSERT INTO studio.candidates(workspace_id,channel_id,topic,source_url,source_type,score,evidence_json,fingerprint) VALUES($1,$2,$3,$4,'youtube',$5,$6::jsonb,$7) ON CONFLICT(channel_id,fingerprint) DO UPDATE SET topic=EXCLUDED.topic,score=EXCLUDED.score,evidence_json=EXCLUDED.evidence_json,discovered_at=now()",
      [
        identity.workspaceId,
        channelId,
        item.title,
        item.url,
        item.score,
        JSON.stringify({ ...item, policyId }),
        `youtube:${video.id}`,
      ],
    );
    result.push(item);
  }
  await tx.query(
    "UPDATE studio.jobs SET status='succeeded' WHERE id=$1 AND channel_id=$2",
    [jobId, channelId],
  );
  return result.sort((a, b) => b.score - a.score);
}
export async function listResearch(tx: SqlTransaction, channelId: string) {
  const channel = await getChannel(tx, channelId);
  return (
    await tx.query<{ evidence: ReturnType<typeof recommend> }>(
      "SELECT evidence_json AS evidence FROM studio.candidates WHERE channel_id=$1 AND source_type='youtube' AND discovered_at>now()-interval '30 days' AND evidence_json->>'policyId'=$2 ORDER BY score DESC LIMIT 50",
      [channelId, channel.activePolicy?.id ?? ""],
    )
  ).rows.map((r) => r.evidence);
}
