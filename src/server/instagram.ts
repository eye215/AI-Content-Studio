/**
 * Instagram performance sync (Instagram API with Instagram Login, free).
 *
 * The owner posts episodes themselves; this pulls their professional
 * account's posts and insights, links each post to the studio content it
 * shows (auto by "EP.NN" in the caption, or picked by hand), and records
 * metric snapshots that feed the dashboard and topic recommendations.
 *
 * Token: Worker secret IG_ACCESS_TOKEN (long-lived, 60 days). It is refreshed
 * every ~20 days and the refreshed token is kept in the private R2 bucket,
 * never in the database or the repository.
 */
import type { SqlTransaction } from "./db/database";
import { StudioError } from "./errors";
import { mediaBucket } from "./production/runtime";

const GRAPH = "https://graph.instagram.com/v23.0";
const TOKEN_KEY = "private/instagram-token.json";
// Workers (free plan) allow 50 outbound requests per call: 25 posts' insights
// plus profile/list/refresh stays under it.
const REFRESH_AFTER_MS = 20 * 24 * 3600 * 1000;
/** Insight metrics we store (metric_snapshots.metric_name). */
const METRICS = [
  "views",
  "reach",
  "likes",
  "comments",
  "saved",
  "shares",
  "total_interactions",
] as const;

type Stored = { token: string; refreshedAt: number };
type Media = {
  id: string;
  caption?: string;
  media_product_type?: string;
  permalink?: string;
  timestamp?: string;
};

async function token(): Promise<string> {
  let stored: Stored | null = null;
  try {
    const obj = await mediaBucket().get(TOKEN_KEY);
    if (obj) stored = JSON.parse(await new Response(obj.body).text());
  } catch {
    stored = null;
  }
  const base = stored?.token || process.env.IG_ACCESS_TOKEN?.trim();
  if (!base) throw new StudioError("INSTAGRAM_NOT_CONFIGURED");
  if (stored && Date.now() - stored.refreshedAt < REFRESH_AFTER_MS)
    return stored.token;
  // Long-lived tokens last 60 days; refreshing extends them another 60.
  const r = await fetch(
    `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(base)}`,
  );
  if (r.ok) {
    const d = (await r.json()) as { access_token?: string };
    if (d.access_token) {
      await mediaBucket().put(
        TOKEN_KEY,
        new TextEncoder().encode(
          JSON.stringify({ token: d.access_token, refreshedAt: Date.now() }),
        ),
        { httpMetadata: { contentType: "application/json" } },
      );
      return d.access_token;
    }
  }
  return base;
}

async function graph<T>(path: string, access: string): Promise<T> {
  const sep = path.includes("?") ? "&" : "?";
  const r = await fetch(
    `${GRAPH}${path}${sep}access_token=${encodeURIComponent(access)}`,
  );
  const d = (await r.json().catch(() => null)) as
    | (T & { error?: { code?: number } })
    | null;
  if (!r.ok || !d || d.error) {
    const code = d?.error?.code;
    // 190 = invalid/expired token
    throw new StudioError(
      code === 190 ? "INSTAGRAM_TOKEN_INVALID" : "INSTAGRAM_API_FAILED",
      code !== 190,
    );
  }
  return d;
}

async function insights(id: string, access: string) {
  // Reels support every metric; feed posts reject some — fall back.
  for (const set of [
    METRICS,
    ["reach", "likes", "comments", "saved", "shares"],
  ]) {
    try {
      const d = await graph<{
        data: {
          name: string;
          values?: { value: number }[];
          total_value?: { value: number };
        }[];
      }>(`/${id}/insights?metric=${set.join(",")}`, access);
      const out: Record<string, number> = {};
      for (const m of d.data)
        out[m.name] = Number(m.total_value?.value ?? m.values?.[0]?.value ?? 0);
      return out;
    } catch (e) {
      if (e instanceof StudioError && e.code === "INSTAGRAM_TOKEN_INVALID")
        throw e;
    }
  }
  return {};
}

/** "EP.04", "EP04", "EP 4", "에피소드 4" → 4 */
export function episodeFromCaption(caption: string | undefined) {
  const m =
    /(?<![A-Za-z])(?:EP|ep|Ep)\s*\.?\s*0*(\d{1,3})\b|에피소드\s*0*(\d{1,3})/.exec(
      caption ?? "",
    );
  const n = Number(m?.[1] ?? m?.[2]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function ensureAccount(
  tx: SqlTransaction,
  workspaceId: string,
  channelId: string,
  me: { user_id?: string; id: string; username?: string },
) {
  const external = String(me.user_id ?? me.id);
  const s = await tx.query<{ id: string }>(
    `INSERT INTO studio.social_accounts(workspace_id,provider,external_account_id,handle,status,credential_ref,identity_confirmed_at)
     VALUES($1,'instagram',$2,$3,'connected','env:IG_ACCESS_TOKEN',now())
     ON CONFLICT(workspace_id,provider,external_account_id)
     DO UPDATE SET handle=EXCLUDED.handle, status='connected', identity_confirmed_at=now()
     RETURNING id`,
    [workspaceId, external, me.username ?? null],
  );
  const socialId = s.rows[0].id;
  const existing = await tx.query<{ id: string }>(
    "SELECT id FROM studio.channel_accounts WHERE channel_id=$1 AND social_account_id=$2",
    [channelId, socialId],
  );
  if (existing.rows[0]) return existing.rows[0].id;
  // Metrics only: publishing stays disabled (auto-posting needs owner approval).
  const c = await tx.query<{ id: string }>(
    `INSERT INTO studio.channel_accounts(workspace_id,channel_id,social_account_id,enabled,publication_policy_json)
     VALUES($1,$2,$3,false,'{"purpose":"metrics","publishEnabled":false}') RETURNING id`,
    [workspaceId, channelId, socialId],
  );
  return c.rows[0].id;
}

/** Latest finished video of a content (a publication must point at a render). */
export async function renderOf(tx: SqlTransaction, contentId: string) {
  const r = await tx.query<{ id: string }>(
    `SELECT r.id FROM studio.renders r JOIN studio.content_versions v ON v.id=r.version_id
     WHERE v.content_id=$1 AND r.status='succeeded' ORDER BY r.created_at DESC LIMIT 1`,
    [contentId],
  );
  return r.rows[0]?.id ?? null;
}

async function linkPost(
  tx: SqlTransaction,
  workspaceId: string,
  accountId: string,
  post: Media,
  renderId: string,
) {
  const r = await tx.query<{ id: string }>(
    `INSERT INTO studio.publications(workspace_id,render_id,channel_account_id,idempotency_key,status,remote_id,remote_url,published_at,metadata_json)
     VALUES($1,$2,$3,$4,'published',$5,$6,$7,$8)
     ON CONFLICT DO NOTHING RETURNING id`,
    [
      workspaceId,
      renderId,
      accountId,
      `instagram:${post.id}`,
      post.id,
      post.permalink ?? `https://www.instagram.com/`,
      post.timestamp ?? new Date().toISOString(),
      JSON.stringify({
        source: "owner_post",
        type: post.media_product_type ?? null,
      }),
    ],
  );
  return r.rows[0]?.id ?? null;
}

export type InstagramPost = {
  id: string;
  caption: string;
  permalink: string | null;
  postedAt: string | null;
  contentId: string | null;
  contentTitle: string | null;
  metrics: Record<string, number>;
};

/**
 * Pull recent posts + insights for the brand's Instagram account. With
 * `link`, first attach that post to that content.
 */
export async function syncInstagram(
  tx: SqlTransaction,
  workspaceId: string,
  channelId: string,
  link?: { postId: string; contentId: string },
) {
  const access = await token();
  const me = await graph<{ user_id?: string; id: string; username?: string }>(
    "/me?fields=user_id,username",
    access,
  );
  const accountId = await ensureAccount(tx, workspaceId, channelId, me);
  const media = await graph<{ data: Media[] }>(
    "/me/media?fields=id,caption,media_product_type,permalink,timestamp&limit=25",
    access,
  );
  // Episodes of this brand, for auto-matching "EP.NN" captions.
  const eps = await tx.query<{ content_id: string; ep: string; title: string }>(
    `SELECT DISTINCT ON (c.id) c.id AS content_id, v.script_json->>'episode' AS ep, c.title
     FROM studio.contents c JOIN studio.content_versions v ON v.content_id=c.id
     WHERE c.channel_id=$1 AND v.script_json ? 'episode'
     ORDER BY c.id, v.version DESC`,
    [channelId],
  );
  const byEpisode = new Map(eps.rows.map((r) => [Number(r.ep), r.content_id]));
  const linked = await tx.query<{
    remote_id: string;
    id: string;
    content_id: string;
    title: string;
  }>(
    `SELECT p.remote_id, p.id, v.content_id, c.title FROM studio.publications p
     JOIN studio.renders r ON r.id=p.render_id JOIN studio.content_versions v ON v.id=r.version_id
     JOIN studio.contents c ON c.id=v.content_id
     WHERE p.channel_account_id=$1`,
    [accountId],
  );
  const pubs = new Map(linked.rows.map((r) => [r.remote_id, r]));
  const posts: InstagramPost[] = [];
  const now = new Date().toISOString();
  for (const m of media.data ?? []) {
    let pub = pubs.get(m.id);
    if (!pub) {
      const target =
        link?.postId === m.id
          ? link.contentId
          : byEpisode.get(episodeFromCaption(m.caption) ?? -1);
      const renderId = target ? await renderOf(tx, target) : null;
      if (target && renderId) {
        const id = await linkPost(tx, workspaceId, accountId, m, renderId);
        if (id) {
          const t = await tx.query<{ title: string }>(
            "SELECT title FROM studio.contents WHERE id=$1",
            [target],
          );
          pub = {
            remote_id: m.id,
            id,
            content_id: target,
            title: t.rows[0]?.title ?? "",
          };
          pubs.set(m.id, pub);
          await tx.query(
            "UPDATE studio.contents SET state='published' WHERE id=$1",
            [target],
          );
        }
      }
    }
    const metrics = await insights(m.id, access);
    if (pub)
      for (const [name, value] of Object.entries(metrics))
        await tx.query(
          `INSERT INTO studio.metric_snapshots(workspace_id,publication_id,provider,metric_name,metric_value,period_start,period_end,observed_at,definition_version)
           VALUES($1,$2,'instagram',$3,$4,$5,$6,$6,'ig-insights-v1') ON CONFLICT DO NOTHING`,
          [workspaceId, pub.id, name, value, m.timestamp ?? now, now],
        );
    posts.push({
      id: m.id,
      caption: (m.caption ?? "").slice(0, 120),
      permalink: m.permalink ?? null,
      postedAt: m.timestamp ?? null,
      contentId: pub?.content_id ?? null,
      contentTitle: pub?.title ?? null,
      metrics,
    });
  }
  // Contents with a finished video, offered for manual linking.
  const linkable = await tx.query<{ id: string; title: string }>(
    `SELECT DISTINCT c.id, c.title, c.created_at FROM studio.contents c
     JOIN studio.content_versions v ON v.content_id=c.id
     JOIN studio.renders r ON r.version_id=v.id AND r.status='succeeded'
     WHERE c.channel_id=$1 ORDER BY c.created_at`,
    [channelId],
  );
  return {
    handle: me.username ?? null,
    posts,
    linkable: linkable.rows.map((r) => ({ id: r.id, title: r.title })),
  };
}

/** Channels whose Instagram account is linked (for the daily scheduled sync). */
export async function linkedChannels(tx: SqlTransaction) {
  const r = await tx.query<{ channel_id: string; workspace_id: string }>(
    `SELECT DISTINCT ca.channel_id, ca.workspace_id FROM studio.channel_accounts ca
     JOIN studio.social_accounts s ON s.id=ca.social_account_id
     WHERE s.provider='instagram' AND s.credential_ref='env:IG_ACCESS_TOKEN'`,
  );
  return r.rows;
}
