/**
 * Hand-entered Instagram numbers for owner-posted episodes, for when the
 * Instagram API connection is not set up. Same tables as the automatic sync
 * (publications + metric_snapshots), so dashboard and recommendations use them.
 */
import { z } from "zod";
import type { SqlTransaction } from "./db/database";
import { StudioError } from "./errors";
import { renderOf } from "./instagram";

export const manualInput = z
  .object({
    contentId: z.uuid(),
    url: z
      .string()
      .trim()
      .max(300)
      .regex(/^https:\/\/(www\.)?instagram\.com\//),
    views: z.number().int().min(0).max(1e10),
    likes: z.number().int().min(0).max(1e9).default(0),
    comments: z.number().int().min(0).max(1e9).default(0),
    saved: z.number().int().min(0).max(1e9).default(0),
    shares: z.number().int().min(0).max(1e9).default(0),
  })
  .strict();

/** instagram.com/reel/ABC123/?igsh=… → ABC123 */
export function shortcode(url: string) {
  const m =
    /instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/([\w-]{5,40})/.exec(url);
  if (!m) throw new StudioError("INSTAGRAM_URL_INVALID");
  return m[1];
}

async function manualAccount(
  tx: SqlTransaction,
  workspaceId: string,
  channelId: string,
) {
  const s = await tx.query<{ id: string }>(
    `INSERT INTO studio.social_accounts(workspace_id,provider,external_account_id,status,credential_ref)
     VALUES($1,'instagram',$2,'unverified','manual')
     ON CONFLICT(workspace_id,provider,external_account_id) DO UPDATE SET credential_ref='manual'
     RETURNING id`,
    [workspaceId, `manual:${channelId}`],
  );
  const socialId = s.rows[0].id;
  const found = await tx.query<{ id: string }>(
    "SELECT id FROM studio.channel_accounts WHERE channel_id=$1 AND social_account_id=$2",
    [channelId, socialId],
  );
  if (found.rows[0]) return found.rows[0].id;
  const c = await tx.query<{ id: string }>(
    `INSERT INTO studio.channel_accounts(workspace_id,channel_id,social_account_id,enabled,publication_policy_json)
     VALUES($1,$2,$3,false,'{"purpose":"manual_metrics","publishEnabled":false}') RETURNING id`,
    [workspaceId, channelId, socialId],
  );
  return c.rows[0].id;
}

export async function recordManual(
  tx: SqlTransaction,
  workspaceId: string,
  channelId: string,
  input: z.infer<typeof manualInput>,
) {
  const owner = await tx.query<{ id: string }>(
    "SELECT id FROM studio.contents WHERE id=$1 AND channel_id=$2",
    [input.contentId, channelId],
  );
  if (!owner.rows[0]) throw new StudioError("NOT_FOUND");
  const renderId = await renderOf(tx, input.contentId);
  if (!renderId) throw new StudioError("NO_FINISHED_VIDEO");
  const code = shortcode(input.url);
  const accountId = await manualAccount(tx, workspaceId, channelId);
  await tx.query(
    `INSERT INTO studio.publications(workspace_id,render_id,channel_account_id,idempotency_key,status,remote_id,remote_url,published_at,metadata_json)
     VALUES($1,$2,$3,$4,'published',$5,$6,now(),'{"source":"owner_post","entry":"manual"}')
     ON CONFLICT DO NOTHING`,
    [
      workspaceId,
      renderId,
      accountId,
      `instagram-manual:${code}`,
      code,
      `https://www.instagram.com/reel/${code}/`,
    ],
  );
  const pub = await tx.query<{ id: string; published_at: Date }>(
    "SELECT id, published_at FROM studio.publications WHERE channel_account_id=$1 AND remote_id=$2",
    [accountId, code],
  );
  const p = pub.rows[0];
  const now = new Date();
  for (const name of ["views", "likes", "comments", "saved", "shares"] as const)
    await tx.query(
      `INSERT INTO studio.metric_snapshots(workspace_id,publication_id,provider,metric_name,metric_value,period_start,period_end,observed_at,definition_version)
       VALUES($1,$2,'instagram',$3,$4,$5,$6,$6,'manual-v1')`,
      [workspaceId, p.id, name, input[name], p.published_at, now],
    );
  await tx.query("UPDATE studio.contents SET state='published' WHERE id=$1", [
    input.contentId,
  ]);
}

export type ManualRow = {
  contentId: string;
  title: string;
  url: string;
  metrics: Record<string, number>;
  observedAt: string;
};

/** Latest numbers per posted episode of the brand, plus episodes to choose. */
export async function listManual(tx: SqlTransaction, channelId: string) {
  const rows = await tx.query<{
    content_id: string;
    title: string;
    url: string;
    metric_name: string;
    metric_value: string;
    observed_at: Date;
  }>(
    `SELECT DISTINCT ON (p.id, s.metric_name) v.content_id, c.title, p.remote_url AS url,
            s.metric_name, s.metric_value::text, s.observed_at
     FROM studio.publications p
     JOIN studio.renders r ON r.id=p.render_id JOIN studio.content_versions v ON v.id=r.version_id
     JOIN studio.contents c ON c.id=v.content_id
     JOIN studio.metric_snapshots s ON s.publication_id=p.id
     WHERE c.channel_id=$1
     ORDER BY p.id, s.metric_name, s.observed_at DESC`,
    [channelId],
  );
  const byContent = new Map<string, ManualRow>();
  for (const r of rows.rows) {
    const row = byContent.get(r.content_id) ?? {
      contentId: r.content_id,
      title: r.title,
      url: r.url,
      metrics: {},
      observedAt: r.observed_at.toISOString(),
    };
    row.metrics[r.metric_name] = Number(r.metric_value);
    if (r.observed_at.toISOString() > row.observedAt)
      row.observedAt = r.observed_at.toISOString();
    byContent.set(r.content_id, row);
  }
  const linkable = await tx.query<{ id: string; title: string }>(
    `SELECT DISTINCT c.id, c.title, c.created_at FROM studio.contents c
     JOIN studio.content_versions v ON v.content_id=c.id
     JOIN studio.renders r ON r.version_id=v.id AND r.status='succeeded'
     WHERE c.channel_id=$1 ORDER BY c.created_at`,
    [channelId],
  );
  return {
    rows: [...byContent.values()],
    linkable: linkable.rows.map((r) => ({ id: r.id, title: r.title })),
  };
}
