import type { z } from "zod";
import {
  type ChannelPolicy,
  channelIdSchema,
  createChannelSchema,
  revisePolicySchema,
  updateChannelSchema,
} from "../domain/channel";
import { requireWrite, type SessionIdentity } from "./auth/session";
import type { SqlTransaction } from "./db/database";
import { StudioError } from "./errors";

export type PolicyVersion = {
  id: string;
  version: number;
  createdAt: string;
  policy: ChannelPolicy;
};
export type Channel = {
  id: string;
  name: string;
  status: "draft" | "active" | "archived";
  revision: number;
  publishEnabled: boolean;
  createdAt: string;
  activePolicy: PolicyVersion | null;
};
const selection = `SELECT c.id,c.name,c.status,c.revision,c.publish_enabled AS "publishEnabled",c.created_at::text AS "createdAt",
 CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object('id',p.id,'version',p.version,'createdAt',p.created_at,'policy',
 jsonb_build_object('concept',p.concept,'audience',p.audience,'language',p.language,'tone',p.tone,'topics',p.topics,
 'prohibitedTopics',p.prohibited_topics,'brand',p.brand_json,'cadence',p.cadence_json,'monetization',p.monetization_json,'reviewMode',p.review_mode)) END AS "activePolicy"
 FROM studio.channels c LEFT JOIN studio.channel_policies p ON c.active_policy_id=p.id AND c.workspace_id=p.workspace_id`;
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new StudioError("INVALID_REQUEST");
  return result.data;
}
export async function listChannels(tx: SqlTransaction) {
  const rows = await tx.query<Channel & Record<string, unknown>>(
    `${selection} ORDER BY c.created_at DESC,c.id`,
  );
  return rows.rows;
}
export async function getChannel(tx: SqlTransaction, id: string) {
  parse(channelIdSchema, id);
  const row = (
    await tx.query<Channel & Record<string, unknown>>(
      `${selection} WHERE c.id=$1`,
      [id],
    )
  ).rows[0];
  if (!row) throw new StudioError("NOT_FOUND");
  return row;
}
async function audit(
  tx: SqlTransaction,
  identity: SessionIdentity,
  id: string,
  action: string,
  revision: number,
) {
  await tx.query(
    "INSERT INTO studio.audit_logs(workspace_id,actor,action,entity_type,entity_id,redacted_details_json) VALUES($1,$2,$3,'channel',$4,$5::jsonb)",
    [
      identity.workspaceId,
      identity.userId,
      action,
      id,
      JSON.stringify({ revision }),
    ],
  );
}
async function insertPolicy(
  tx: SqlTransaction,
  identity: SessionIdentity,
  channelId: string,
  version: number,
  policy: ChannelPolicy,
) {
  const result = await tx.query<{ id: string }>(
    `INSERT INTO studio.channel_policies(workspace_id,channel_id,version,concept,audience,language,tone,topics,prohibited_topics,brand_json,cadence_json,review_mode,monetization_json)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,'manual',$12::jsonb) RETURNING id`,
    [
      identity.workspaceId,
      channelId,
      version,
      policy.concept,
      policy.audience,
      policy.language,
      policy.tone,
      JSON.stringify(policy.topics),
      JSON.stringify(policy.prohibitedTopics),
      JSON.stringify(policy.brand),
      JSON.stringify(policy.cadence),
      JSON.stringify(policy.monetization),
    ],
  );
  return result.rows[0].id;
}
export async function createChannel(
  tx: SqlTransaction,
  identity: SessionIdentity,
  input: unknown,
) {
  requireWrite(identity);
  const data = parse(createChannelSchema, input);
  const result = await tx.query<{ id: string }>(
    "INSERT INTO studio.channels(workspace_id,name) VALUES($1,$2) RETURNING id",
    [identity.workspaceId, data.name],
  );
  const id = result.rows[0].id;
  const policyId = await insertPolicy(tx, identity, id, 1, data.policy);
  await tx.query("UPDATE studio.channels SET active_policy_id=$1 WHERE id=$2", [
    policyId,
    id,
  ]);
  await audit(tx, identity, id, "channel.created", 1);
  return getChannel(tx, id);
}
async function lockChannel(
  tx: SqlTransaction,
  id: string,
  expectedRevision: number,
) {
  parse(channelIdSchema, id);
  const result = await tx.query<{ revision: number; status: string }>(
    "SELECT revision,status FROM studio.channels WHERE id=$1 FOR UPDATE",
    [id],
  );
  if (!result.rows[0]) throw new StudioError("NOT_FOUND");
  if (result.rows[0].revision !== expectedRevision)
    throw new StudioError("CONFLICT");
  return result.rows[0];
}
export async function updateChannel(
  tx: SqlTransaction,
  identity: SessionIdentity,
  id: string,
  input: unknown,
) {
  requireWrite(identity);
  const data = parse(updateChannelSchema, input);
  await lockChannel(tx, id, data.expectedRevision);
  await tx.query(
    "UPDATE studio.channels SET name=COALESCE($1,name),status=COALESCE($2,status),publish_enabled=false,revision=revision+1 WHERE id=$3",
    [data.name ?? null, data.status ?? null, id],
  );
  await audit(tx, identity, id, "channel.updated", data.expectedRevision + 1);
  return getChannel(tx, id);
}
export async function revisePolicy(
  tx: SqlTransaction,
  identity: SessionIdentity,
  id: string,
  input: unknown,
) {
  requireWrite(identity);
  const data = parse(revisePolicySchema, input);
  const channel = await lockChannel(tx, id, data.expectedRevision);
  if (channel.status === "archived") throw new StudioError("CONFLICT");
  const version = (
    await tx.query<{ next: number }>(
      "SELECT COALESCE(MAX(version),0)+1 AS next FROM studio.channel_policies WHERE channel_id=$1",
      [id],
    )
  ).rows[0].next;
  const policyId = await insertPolicy(tx, identity, id, version, data.policy);
  await tx.query(
    "UPDATE studio.channels SET active_policy_id=$1,revision=revision+1,publish_enabled=false WHERE id=$2",
    [policyId, id],
  );
  await audit(
    tx,
    identity,
    id,
    "channel.policy_revised",
    data.expectedRevision + 1,
  );
  return getChannel(tx, id);
}
export async function policyHistory(tx: SqlTransaction, id: string) {
  await getChannel(tx, id);
  return (
    await tx.query<{
      id: string;
      version: number;
      concept: string;
      createdAt: string;
    }>(
      'SELECT id,version,concept,created_at AS "createdAt" FROM studio.channel_policies WHERE channel_id=$1 ORDER BY version DESC',
      [id],
    )
  ).rows;
}
export async function accountStatus(tx: SqlTransaction, id: string) {
  await getChannel(tx, id);
  // Credentials, scope payloads and external account identifiers never enter this response.
  const rows = await tx.query<{
    provider: "youtube" | "instagram";
    status: string;
    identityConfirmed: boolean;
    expired: boolean;
  }>(
    `SELECT s.provider,s.status,
   s.identity_confirmed_at IS NOT NULL AS "identityConfirmed",s.expiry_at IS NOT NULL AND s.expiry_at<=now() AS expired
   FROM studio.channel_accounts ca JOIN studio.social_accounts s ON ca.social_account_id=s.id AND ca.workspace_id=s.workspace_id WHERE ca.channel_id=$1`,
    [id],
  );
  return (["youtube", "instagram"] as const).map((provider) => ({
    provider,
    state: rows.rows.some((r) => r.provider === provider)
      ? "registered_unverified"
      : "not_connected",
    oauthVerified: false,
    publishEnabled: false,
  }));
}
