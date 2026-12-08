import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Database,
  openEmbedded,
  withWorkspace,
} from "../src/server/db/database";
import {
  fixtureSql,
  migrate,
  rollbackLocal,
} from "../src/server/db/migrations";

const workspaceA = "11111111-1111-4111-8111-111111111111";
const workspaceB = "22222222-2222-4222-8222-222222222222";
const userA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const channelA = "11111111-aaaa-4111-8111-111111111111";
const channelB = "22222222-aaaa-4222-8222-222222222222";
const actor = { userId: userA, workspaceId: workspaceA };
let db: Database;

beforeAll(async () => {
  db = await openEmbedded();
  await migrate(db);
  await db.exec(await fixtureSql());
});
afterAll(async () => {
  await db?.close();
});

describe("actual PostgreSQL schema and runtime role", () => {
  it("applies once and safely re-applies the identical migration", async () => {
    await migrate(db);
    const result = await db.query("SELECT * FROM studio_migrations.applied");
    expect(result.rows).toHaveLength(4);
  });
  it("all domain and session tables enable and force RLS", async () => {
    const result = await db.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='studio' AND c.relkind='r'`,
    );
    expect(result.rows.map((row) => row.relname).sort()).toEqual(
      [
        "workspaces",
        "memberships",
        "channels",
        "channel_policies",
        "social_accounts",
        "channel_accounts",
        "candidates",
        "media_assets",
        "rights_records",
        "products",
        "affiliate_links",
        "contents",
        "content_versions",
        "content_assets",
        "renders",
        "approvals",
        "publications",
        "metric_snapshots",
        "jobs",
        "revenue_entries",
        "cost_entries",
        "audit_logs",
        "provider_configs",
        "auth_sessions",
        "reel_reviews",
        "reel_review_events",
      ].sort(),
    );
    expect(
      result.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity),
    ).toBe(true);
  });
  it("an unscoped runtime read returns no tenant data", async () => {
    await db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE studio_runtime");
      expect(
        (await tx.query("SELECT * FROM studio.channels")).rows,
      ).toHaveLength(0);
      expect(
        (await tx.query("SELECT * FROM studio.workspaces")).rows,
      ).toHaveLength(0);
    });
  });
  it("two concept fixtures have independent policies and publication defaults off", async () => {
    const result = await withWorkspace(db, actor, (tx) =>
      tx.query<{ concept: string; publish_enabled: boolean }>(
        `SELECT p.concept,c.publish_enabled FROM studio.channels c JOIN studio.channel_policies p ON p.id=c.active_policy_id`,
      ),
    );
    expect(result.rows).toHaveLength(2);
    expect(new Set(result.rows.map((row) => row.concept)).size).toBe(2);
    expect(result.rows.every((row) => row.publish_enabled === false)).toBe(
      true,
    );
  });
  it("cross-workspace membership is denied", async () => {
    await expect(
      withWorkspace(db, { userId: userA, workspaceId: workspaceB }, (tx) =>
        tx.query("SELECT * FROM studio.channels"),
      ),
    ).rejects.toThrow("WORKSPACE_ACCESS_DENIED");
  });
  it("a known foreign channel ID is not visible", async () => {
    const result = await withWorkspace(db, actor, (tx) =>
      tx.query("SELECT * FROM studio.channels WHERE id=$1", [channelB]),
    );
    expect(result.rows).toHaveLength(0);
  });
  it("cross-workspace insert fails in PostgreSQL even without app validation", async () => {
    await expect(
      withWorkspace(db, actor, (tx) =>
        tx.query(
          "INSERT INTO studio.channels(workspace_id,name) VALUES($1,$2)",
          [workspaceB, "Denied"],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
  it("cross-workspace FK cannot be attached to an owned row", async () => {
    await expect(
      withWorkspace(db, actor, (tx) =>
        tx.query(
          `INSERT INTO studio.channel_policies(workspace_id,channel_id,version,concept,audience,tone) VALUES($1,$2,2,'c','a','t')`,
          [workspaceA, channelB],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });
  it("viewer can read but cannot insert", async () => {
    const viewer = randomUUID();
    await db.query(
      "INSERT INTO studio.memberships(workspace_id,user_id,role) VALUES($1,$2,'viewer')",
      [workspaceA, viewer],
    );
    const identity = { userId: viewer, workspaceId: workspaceA };
    expect(
      (
        await withWorkspace(db, identity, (tx) =>
          tx.query("SELECT * FROM studio.channels"),
        )
      ).rows.length,
    ).toBeGreaterThan(0);
    await expect(
      withWorkspace(db, identity, (tx) =>
        tx.query(
          "INSERT INTO studio.channels(workspace_id,name) VALUES($1,'denied')",
          [workspaceA],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
  it("runtime cannot grant itself membership or change immutable policies", async () => {
    await expect(
      withWorkspace(db, actor, (tx) =>
        tx.query(
          "INSERT INTO studio.memberships(workspace_id,user_id,role) VALUES($1,$2,'admin')",
          [workspaceA, userB],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      withWorkspace(db, actor, (tx) =>
        tx.query(
          "UPDATE studio.channel_policies SET tone='changed' WHERE channel_id=$1",
          [channelA],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
  });
  it("policy cannot be pointed at a different channel in same workspace", async () => {
    const policy = (
      await db.query(
        "SELECT id FROM studio.channel_policies WHERE channel_id<>$1 LIMIT 1",
        [channelA],
      )
    ).rows[0];
    await expect(
      withWorkspace(db, actor, (tx) =>
        tx.query("UPDATE studio.channels SET active_policy_id=$1 WHERE id=$2", [
          policy.id,
          channelA,
        ]),
      ),
    ).rejects.toThrow(/foreign key/);
  });
  it("Facebook cannot enter the provider table", async () => {
    await expect(
      withWorkspace(db, actor, (tx) =>
        tx.query(
          "INSERT INTO studio.social_accounts(workspace_id,provider,external_account_id,handle) VALUES($1,'facebook','fixture','fixture')",
          [workspaceA],
        ),
      ),
    ).rejects.toThrow(/check constraint/);
  });
  it("runtime has no destructive DELETE privilege", async () => {
    await expect(
      withWorkspace(db, actor, (tx) => tx.query("DELETE FROM studio.channels")),
    ).rejects.toThrow(/permission denied/);
  });
  it("workspace context does not leak to the next transaction", async () => {
    await withWorkspace(db, actor, (tx) =>
      tx.query("SELECT * FROM studio.channels"),
    );
    await db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE studio_runtime");
      expect(
        (await tx.query("SELECT * FROM studio.channels")).rows,
      ).toHaveLength(0);
    });
  });
  it("job idempotency survives repeated queue insertion", async () => {
    const insert = () =>
      withWorkspace(db, actor, (tx) =>
        tx.query(
          "INSERT INTO studio.jobs(workspace_id,type,idempotency_key) VALUES($1,'render','same-slot')",
          [workspaceA],
        ),
      );
    await insert();
    await expect(insert()).rejects.toThrow(/unique constraint/);
  });
  it("financial unknown values stay null and cannot be erased by runtime", async () => {
    await withWorkspace(db, actor, (tx) =>
      tx.query(
        `INSERT INTO studio.revenue_entries(workspace_id,channel_id,source,source_record_id,currency,status,earned_period,attribution_type) VALUES($1,$2,'manual','unknown','KRW','unavailable','2026-01-01','channel')`,
        [workspaceA, channelA],
      ),
    );
    const result = await withWorkspace(db, actor, (tx) =>
      tx.query("SELECT amount_minor FROM studio.revenue_entries"),
    );
    expect(result.rows[0].amount_minor).toBeNull();
    await expect(
      withWorkspace(db, actor, (tx) =>
        tx.query("UPDATE studio.revenue_entries SET amount_minor=0"),
      ),
    ).rejects.toThrow(/permission denied/);
  });
  it("rejects invalid IDs without interpolating any SQL", async () => {
    await expect(
      withWorkspace(
        db,
        { userId: "'; DROP SCHEMA studio", workspaceId: workspaceA },
        (tx) => tx.query("SELECT 1"),
      ),
    ).rejects.toThrow("INVALID_WORKSPACE_IDENTITY");
  });
  it("will not perform rollback without explicit disposable designation", async () => {
    await expect(rollbackLocal(db, false)).rejects.toThrow(
      "ROLLBACK_REQUIRES_DISPOSABLE_DATABASE",
    );
  });
});

describe("migration recovery", () => {
  it("rolls an empty disposable DB down and reapplies its schema", async () => {
    const scratch = await openEmbedded();
    try {
      await migrate(scratch);
      await rollbackLocal(scratch, true);
      await migrate(scratch);
      expect(
        (await scratch.query("SELECT * FROM studio.channels")).rows,
      ).toHaveLength(0);
    } finally {
      await scratch.close();
    }
  });
  it("refuses destructive rollback if audit/financial/private-media data exists", async () => {
    const scratch = await openEmbedded();
    try {
      await migrate(scratch);
      await scratch.exec(await fixtureSql());
      await scratch.query(
        "INSERT INTO studio.audit_logs(workspace_id,actor,action,entity_type) VALUES($1,$2,'fixture','test')",
        [workspaceA, userA],
      );
      await expect(rollbackLocal(scratch, true)).rejects.toThrow(
        "ROLLBACK_REFUSED_RETAINED_DATA",
      );
    } finally {
      await scratch.close();
    }
  });
});
