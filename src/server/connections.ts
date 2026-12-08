import { z } from "zod";
import { readOwner } from "./auth/owner";
import { requireWrite, type SessionIdentity } from "./auth/session";
import { getChannel } from "./channels";
import type { SqlTransaction } from "./db/database";
import { StudioError } from "./errors";
import type { destinations } from "./providers/upload-post";
export const connectionInput = z
  .object({
    channelId: z.uuid(),
    profile: z.string().min(1).max(100),
    expectedRevision: z.number().int().positive(),
    action: z.enum(["map", "connect"]),
  })
  .strict();
export async function requireProviderOwner(identity: SessionIdentity) {
  requireWrite(identity);
  const owner = await readOwner();
  if (
    !owner ||
    owner.userId !== identity.userId ||
    owner.workspaceId !== identity.workspaceId
  )
    throw new StudioError("FORBIDDEN");
}
export async function mapDestination(
  tx: SqlTransaction,
  identity: SessionIdentity,
  input: z.infer<typeof connectionInput>,
  destination: ReturnType<typeof destinations>[number],
) {
  requireWrite(identity);
  if (
    destination.profile !== input.profile ||
    !destination.connected ||
    !destination.externalId ||
    !destination.handle
  )
    throw new StudioError("ACCOUNT_IDENTITY_UNVERIFIED");
  await tx.query("SELECT id FROM studio.workspaces WHERE id=$1 FOR UPDATE", [
    identity.workspaceId,
  ]);
  await tx.query("SELECT id FROM studio.channels WHERE id=$1 FOR UPDATE", [
    input.channelId,
  ]);
  const channel = await getChannel(tx, input.channelId);
  if (
    channel.revision !== input.expectedRevision ||
    channel.status === "archived"
  )
    throw new StudioError("CONFLICT");
  const taken = await tx.query(
    "SELECT ca.id FROM studio.channel_accounts ca JOIN studio.social_accounts s ON s.id=ca.social_account_id AND s.workspace_id=ca.workspace_id WHERE s.provider='instagram' AND s.external_account_id=$1 AND ca.channel_id<>$2 AND ca.publication_policy_json->>'mappingStatus'='active'",
    [destination.externalId, input.channelId],
  );
  if (taken.rows.length) throw new StudioError("ACCOUNT_ALREADY_MAPPED");
  const account = await tx.query<{ id: string }>(
    "INSERT INTO studio.social_accounts(workspace_id,provider,external_account_id,handle,status,credential_ref,identity_confirmed_at) VALUES($1,'instagram',$2,$3,'connected','env:UPLOAD_POST_API_KEY',now()) ON CONFLICT(workspace_id,provider,external_account_id) DO UPDATE SET handle=EXCLUDED.handle,status='connected',identity_confirmed_at=now(),credential_ref=EXCLUDED.credential_ref RETURNING id",
    [identity.workspaceId, destination.externalId, destination.handle],
  );
  await tx.query(
    'UPDATE studio.channel_accounts SET enabled=false,publication_policy_json=publication_policy_json || \'{"mappingStatus":"inactive"}\'::jsonb WHERE channel_id=$1',
    [input.channelId],
  );
  await tx.query(
    "INSERT INTO studio.channel_accounts(workspace_id,channel_id,social_account_id,enabled,publication_policy_json) VALUES($1,$2,$3,false,$4::jsonb) ON CONFLICT(channel_id,social_account_id) DO UPDATE SET enabled=false,publication_policy_json=EXCLUDED.publication_policy_json",
    [
      identity.workspaceId,
      input.channelId,
      account.rows[0].id,
      JSON.stringify({
        adapter: "upload-post",
        profile: destination.profile,
        mappingStatus: "active",
        reviewMode: "manual",
      }),
    ],
  );
  await tx.query(
    "UPDATE studio.channels SET revision=revision+1,publish_enabled=false WHERE id=$1",
    [input.channelId],
  );
  await tx.query(
    "INSERT INTO studio.audit_logs(workspace_id,actor,action,entity_type,entity_id,redacted_details_json) VALUES($1,$2,'channel.account_mapped','channel',$3,'{\"provider\":\"instagram\",\"publishEnabled\":false}')",
    [identity.workspaceId, identity.userId, input.channelId],
  );
  return {
    channelId: input.channelId,
    handle: destination.handle,
    profile: destination.profile,
    publishEnabled: false,
    revision: input.expectedRevision + 1,
  };
}
export async function listMappings(tx: SqlTransaction) {
  return (
    await tx.query<{
      channelId: string;
      handle: string;
      profile: string;
      verifiedAt: string;
    }>(
      `SELECT ca.channel_id AS "channelId",s.handle,ca.publication_policy_json->>'profile' AS profile,s.identity_confirmed_at::text AS "verifiedAt" FROM studio.channel_accounts ca JOIN studio.social_accounts s ON s.id=ca.social_account_id AND s.workspace_id=ca.workspace_id WHERE ca.publication_policy_json->>'mappingStatus'='active' AND s.provider='instagram'`,
    )
  ).rows;
}
