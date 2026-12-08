import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { channelPresets } from "../src/domain/channel";
import { newOwner, provisionWorkspace } from "../src/server/auth/owner";
import { createChannel } from "../src/server/channels";
import { loadDashboard } from "../src/server/dashboard";
import {
  type Database,
  openEmbedded,
  withWorkspace,
} from "../src/server/db/database";
import { migrate } from "../src/server/db/migrations";

let db: Database;
const identity = async () => {
  const owner = await newOwner(randomBytes(24).toString("base64url"));
  await provisionWorkspace(db, owner, "Synthetic studio");
  return { ...owner, role: "admin" as const, sessionId: randomUUID() };
};
beforeAll(async () => {
  db = await openEmbedded();
  await migrate(db);
});
afterAll(async () => {
  await db.close();
});
describe("tenant-scoped dashboard with real observations", () => {
  it("keeps an empty workspace empty and distinguishes uncollected metrics from zero", async () => {
    const id = await identity();
    expect(
      await withWorkspace(db, id, (tx) =>
        loadDashboard(tx, id.workspaceId, async () => []),
      ),
    ).toEqual([]);
    await withWorkspace(db, id, async (tx) => {
      await createChannel(tx, id, {
        name: "Synthetic brand",
        policy: channelPresets[0].policy,
      });
      const [b] = await loadDashboard(tx, id.workspaceId, async () => []);
      expect(b.views).toBeNull();
      expect(b.revenue).toEqual([]);
      expect(b.contents).toBe(0);
      expect(b.published).toBe(0);
    });
  });
  it("does not multiply latest view counts across accounts, versions or snapshots; excludes estimates and other tenants", async () => {
    const id = await identity(),
      other = await identity();
    await withWorkspace(db, other, (tx) =>
      createChannel(tx, other, {
        name: "Other tenant private brand",
        policy: channelPresets[0].policy,
      }),
    );
    await withWorkspace(db, id, async (tx) => {
      const brand = await createChannel(tx, id, {
        name: "Synthetic discovery",
        policy: channelPresets[0].policy,
      });
      const ids = Array.from({ length: 6 }, () => randomUUID()),
        [account, mapping, content, version, render, publication] = ids;
      await tx.query(
        "INSERT INTO studio.social_accounts(id,workspace_id,provider,external_account_id,handle,status) VALUES($1,$2,'instagram','synthetic-id','synthetic','connected')",
        [account, id.workspaceId],
      );
      await tx.query(
        "INSERT INTO studio.channel_accounts(id,workspace_id,channel_id,social_account_id,enabled) VALUES($1,$2,$3,$4,true)",
        [mapping, id.workspaceId, brand.id, account],
      );
      await tx.query(
        "INSERT INTO studio.contents(id,workspace_id,channel_id,title,policy_id,fingerprint) VALUES($1,$2,$3,'synthetic',$4,'synthetic-content')",
        [content, id.workspaceId, brand.id, brand.activePolicy?.id],
      );
      await tx.query(
        "INSERT INTO studio.content_versions(id,workspace_id,content_id,version,script_json,timeline_json,template_version) VALUES($1,$2,$3,1,'{}','{}','test')",
        [version, id.workspaceId, content],
      );
      await tx.query(
        "INSERT INTO studio.renders(id,workspace_id,version_id) VALUES($1,$2,$3)",
        [render, id.workspaceId, version],
      );
      await tx.query(
        "INSERT INTO studio.publications(id,workspace_id,render_id,channel_account_id,idempotency_key,status,remote_id,remote_url,published_at) VALUES($1,$2,$3,$4,'synthetic','published','fake','https://example.invalid/post',now())",
        [publication, id.workspaceId, render, mapping],
      );
      for (const [date, value] of [
        ["2026-01-01", 10],
        ["2026-01-02", 0],
      ] as const)
        await tx.query(
          "INSERT INTO studio.metric_snapshots(workspace_id,publication_id,provider,metric_name,metric_value,period_start,period_end,observed_at,definition_version) VALUES($1,$2,'instagram','views',$3,'2026-01-01','2026-01-02',$4,'test')",
          [id.workspaceId, publication, value, date],
        );
      for (const [currency, status, value] of [
        ["KRW", "confirmed", 500],
        ["USD", "confirmed", 200],
        ["KRW", "estimated", 900],
      ] as const)
        await tx.query(
          "INSERT INTO studio.revenue_entries(workspace_id,channel_id,source,source_record_id,amount_minor,currency,status,earned_period,attribution_type) VALUES($1,$2,'synthetic',$3,$4,$5,$6,'2026-01-01','test')",
          [id.workspaceId, brand.id, randomUUID(), value, currency, status],
        );
      const data = await loadDashboard(tx, id.workspaceId, async () => []);
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({
        contents: 1,
        published: 1,
        accounts: 1,
        views: "0",
        rendered: 0,
      });
      expect(data[0].revenue).toHaveLength(2);
      expect(data[0].revenue.find((r) => r.currency === "KRW")?.amount).toBe(
        "500",
      );
    });
  });
});
