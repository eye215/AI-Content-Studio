import { listChannels } from "./channels";
import type { SqlTransaction } from "./db/database";
import { listReels, type Receipt } from "./reels/library";
import { listReviews } from "./reels/reviews";

type CountRow = {
  channelId: string;
  contents: number;
  published: number;
  scheduled: number;
  failed: number;
  accounts: number;
  views: string | null;
};
export async function loadDashboard(
  tx: SqlTransaction,
  workspaceId: string,
  readReels = listReels,
) {
  const channels = await listChannels(tx);
  // Independent correlated aggregates prevent content/account/metric joins from multiplying totals.
  const rows = (
    await tx.query<CountRow>(`
 SELECT c.id AS "channelId",
 (SELECT COUNT(*)::int FROM studio.contents x WHERE x.channel_id=c.id) AS contents,
 (SELECT COUNT(*)::int FROM studio.publications p JOIN studio.renders r ON r.id=p.render_id JOIN studio.content_versions v ON v.id=r.version_id JOIN studio.contents x ON x.id=v.content_id WHERE x.channel_id=c.id AND p.status='published') AS published,
 (SELECT COUNT(*)::int FROM studio.publications p JOIN studio.renders r ON r.id=p.render_id JOIN studio.content_versions v ON v.id=r.version_id JOIN studio.contents x ON x.id=v.content_id WHERE x.channel_id=c.id AND p.status='scheduled') AS scheduled,
 (SELECT COUNT(*)::int FROM studio.jobs j WHERE j.channel_id=c.id AND j.status='failed') AS failed,
 (SELECT COUNT(*)::int FROM studio.channel_accounts a WHERE a.channel_id=c.id AND a.enabled AND EXISTS(SELECT 1 FROM studio.social_accounts s WHERE s.id=a.social_account_id AND s.status='connected')) AS accounts,
 (SELECT SUM(m.metric_value)::text FROM (SELECT DISTINCT ON (s.publication_id) s.metric_value FROM studio.metric_snapshots s JOIN studio.publications p ON p.id=s.publication_id JOIN studio.renders r ON r.id=p.render_id JOIN studio.content_versions v ON v.id=r.version_id JOIN studio.contents x ON x.id=v.content_id WHERE x.channel_id=c.id AND s.metric_name='views' AND s.metric_value IS NOT NULL ORDER BY s.publication_id,s.observed_at DESC,s.id DESC) m) AS views
 FROM studio.channels c ORDER BY c.created_at DESC,c.id`)
  ).rows;
  const revenue = (
    await tx.query<{ channelId: string; currency: string; amount: string }>(
      `SELECT channel_id AS "channelId",currency,SUM(amount_minor)::text AS amount FROM studio.revenue_entries WHERE status='confirmed' GROUP BY channel_id,currency`,
    )
  ).rows;
  const reels = await readReels(
    workspaceId,
    channels.map((c) => c.id),
  );
  const reviews = await listReviews(tx);
  return channels.map((channel) => {
    const counts = rows.find((r) => r.channelId === channel.id);
    const artifacts = reels.filter((r) => r.channelId === channel.id);
    const approved = artifacts.filter((r) =>
      reviews.some(
        (v) =>
          v.channelId === channel.id &&
          v.renderKey === r.id &&
          v.videoHash === r.sha256 &&
          v.state === "approved" &&
          v.current,
      ),
    ).length;
    return {
      channel,
      contents: counts?.contents ?? 0,
      published: counts?.published ?? 0,
      scheduled: counts?.scheduled ?? 0,
      failed: counts?.failed ?? 0,
      accounts: counts?.accounts ?? 0,
      views: counts?.views ?? null,
      revenue: revenue
        .filter((r) => r.channelId === channel.id)
        .map(({ currency, amount }) => ({ currency, amount })),
      rendered: artifacts.length,
      approved,
      pending: artifacts.filter(
        (r) =>
          !reviews.some(
            (v) =>
              v.channelId === channel.id &&
              v.renderKey === r.id &&
              v.videoHash === r.sha256 &&
              v.state === "approved" &&
              v.current,
          ),
      ).length,
      latest: artifacts[0] as Receipt | undefined,
    };
  });
}
export type BrandOverview = Awaited<ReturnType<typeof loadDashboard>>[number];
export function sumViews(brands: BrandOverview[]) {
  const known = brands.filter((b) => b.views !== null);
  return {
    value: known.length
      ? known.reduce((s, b) => s + BigInt(b.views ?? 0), 0n).toString()
      : null,
    partial: known.length > 0 && known.length < brands.length,
  };
}
