import { z } from "zod";
import { requireWrite, type SessionIdentity } from "../auth/session";
import { getChannel } from "../channels";
import type { SqlTransaction } from "../db/database";
import { StudioError } from "../errors";
import type { ReviewArtifact } from "./review-artifact";

export const reviewInput = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("approve"),
      expectedRevision: z.number().int().nonnegative(),
      watched: z.literal(true),
    })
    .strict(),
  z
    .object({
      action: z.literal("request_changes"),
      expectedRevision: z.number().int().nonnegative(),
      feedback: z.string().trim().min(1).max(2000),
    })
    .strict(),
]);
export type Review = {
  id: string;
  channelId: string;
  renderKey: string;
  rootKey: string;
  videoHash: string;
  revision: number;
  state: "approved" | "changes_requested" | "superseded";
  current: boolean;
};
const selection = `SELECT r.id,r.channel_id AS "channelId",r.render_key AS "renderKey",r.root_key AS "rootKey",r.video_hash AS "videoHash",r.revision,r.state,
 (r.policy_id=c.active_policy_id AND r.channel_revision=c.revision) AS current
 FROM studio.reel_reviews r JOIN studio.channels c ON c.id=r.channel_id AND c.workspace_id=r.workspace_id`;
export async function listReviews(tx: SqlTransaction) {
  return (await tx.query<Review & Record<string, unknown>>(selection)).rows;
}
export async function reviewProgress(tx: SqlTransaction) {
  // Each lineage and each identical MP4 can count only once. Three never enables publishing.
  return (
    await tx.query<{ channelId: string; approved: number }>(`
    SELECT r.channel_id AS "channelId", LEAST(3,COUNT(DISTINCT r.video_hash),COUNT(DISTINCT r.root_key))::int AS approved
    FROM studio.reel_reviews r JOIN studio.channels c ON c.id=r.channel_id AND c.workspace_id=r.workspace_id
    WHERE r.state='approved' AND r.policy_id=c.active_policy_id AND r.channel_revision=c.revision
    GROUP BY r.channel_id`)
  ).rows;
}
export async function reviewHistory(
  tx: SqlTransaction,
  channelId: string,
  renderKey: string,
) {
  await getChannel(tx, channelId);
  return (
    await tx.query<{
      id: string;
      action: string;
      feedback: string;
      createdAt: string;
      renderKey: string;
    }>(
      `
    SELECT e.id,e.action,e.feedback,e.created_at::text AS "createdAt",r.render_key AS "renderKey"
    FROM studio.reel_review_events e JOIN studio.reel_reviews r ON r.id=e.review_id AND r.workspace_id=e.workspace_id
    WHERE r.channel_id=$1 AND r.root_key=(SELECT root_key FROM studio.reel_reviews WHERE channel_id=$1 AND render_key=$2)
    ORDER BY e.sequence`,
      [channelId, renderKey],
    )
  ).rows;
}
async function event(
  tx: SqlTransaction,
  identity: SessionIdentity,
  reviewId: string,
  action: string,
  feedback: string,
  snapshot: unknown,
) {
  await tx.query(
    `INSERT INTO studio.reel_review_events(workspace_id,review_id,actor,action,feedback,snapshot_json) VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
    [
      identity.workspaceId,
      reviewId,
      identity.userId,
      action,
      feedback,
      JSON.stringify(snapshot),
    ],
  );
}
/** artifact is a server-verified snapshot, never data accepted from the HTTP client. */
export async function decideReview(
  tx: SqlTransaction,
  identity: SessionIdentity,
  artifact: ReviewArtifact,
  input: unknown,
) {
  requireWrite(identity);
  const parsed = reviewInput.safeParse(input);
  if (!parsed.success) throw new StudioError("INVALID_REQUEST");
  const data = parsed.data;
  if (data.action === "approve" && identity.role !== "admin")
    throw new StudioError("FORBIDDEN");
  if (identity.workspaceId !== artifact.workspaceId)
    throw new StudioError("NOT_FOUND");
  await tx.query("SELECT id FROM studio.channels WHERE id=$1 FOR UPDATE", [
    artifact.channelId,
  ]);
  const channel = await getChannel(tx, artifact.channelId);
  if (channel.status === "archived" || !channel.activePolicy)
    throw new StudioError("CONFLICT");
  const existing = (
    await tx.query<Review & Record<string, unknown>>(
      `${selection} WHERE r.channel_id=$1 AND r.render_key=$2`,
      [artifact.channelId, artifact.renderKey],
    )
  ).rows[0];
  if ((existing?.revision ?? 0) !== data.expectedRevision)
    throw new StudioError("CONFLICT");
  if (existing?.state === "superseded")
    throw new StudioError("REVIEW_SUPERSEDED");
  if (existing && existing.videoHash !== artifact.videoHash)
    throw new StudioError("REVIEW_ARTIFACT_CHANGED");
  if (existing?.state === "changes_requested" && data.action === "approve")
    throw new StudioError("NEW_REVISION_REQUIRED");
  const state = data.action === "approve" ? "approved" : "changes_requested";
  let rootKey = existing?.rootKey ?? artifact.renderKey;
  if (!existing && artifact.parentKey) {
    const parent = (
      await tx.query<Review & Record<string, unknown>>(
        `${selection} WHERE r.channel_id=$1 AND r.render_key=$2`,
        [artifact.channelId, artifact.parentKey],
      )
    ).rows[0];
    if (
      parent?.state !== "changes_requested" ||
      parent.videoHash === artifact.videoHash
    )
      throw new StudioError("REVISION_PARENT_INVALID");
    rootKey = parent.rootKey;
    await tx.query(
      "UPDATE studio.reel_reviews SET state='superseded',revision=revision+1,updated_at=now() WHERE id=$1",
      [parent.id],
    );
    await event(tx, identity, parent.id, "superseded", "", {
      replacement: artifact.renderKey,
    });
  }
  const snapshot = {
    ...artifact,
    policyId: channel.activePolicy.id,
    channelRevision: channel.revision,
    watched: data.action === "approve",
  };
  const result = await tx.query<{ id: string }>(
    `INSERT INTO studio.reel_reviews(workspace_id,channel_id,render_key,root_key,parent_key,video_hash,policy_id,channel_revision,state)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT(workspace_id,channel_id,render_key) DO UPDATE SET state=EXCLUDED.state,policy_id=EXCLUDED.policy_id,channel_revision=EXCLUDED.channel_revision,revision=studio.reel_reviews.revision+1,updated_at=now()
    RETURNING id`,
    [
      identity.workspaceId,
      artifact.channelId,
      artifact.renderKey,
      rootKey,
      artifact.parentKey,
      artifact.videoHash,
      channel.activePolicy.id,
      channel.revision,
      state,
    ],
  );
  await event(
    tx,
    identity,
    result.rows[0].id,
    state,
    data.action === "request_changes" ? data.feedback : "",
    snapshot,
  );
  await tx.query(
    `INSERT INTO studio.audit_logs(workspace_id,actor,action,entity_type,entity_id,redacted_details_json) VALUES($1,$2,$3,'reel_review',$4,'{"publication":"disabled"}')`,
    [identity.workspaceId, identity.userId, `reel.${state}`, result.rows[0].id],
  );
  return {
    state,
    revision: (existing?.revision ?? 0) + 1,
    publication: "disabled",
  };
}
