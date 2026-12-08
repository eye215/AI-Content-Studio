import { randomBytes, randomUUID } from "node:crypto";
import { escapeLiteral } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { channelPresets } from "../src/domain/channel";
import { newOwner, provisionWorkspace } from "../src/server/auth/owner";
import {
  createSession,
  revokeSession,
  withSession,
} from "../src/server/auth/session";
import {
  createChannel,
  getChannel,
  revisePolicy,
} from "../src/server/channels";
import {
  type Database,
  openPostgres,
  withWorkspace,
} from "../src/server/db/database";
import { fixtureSql, migrate } from "../src/server/db/migrations";
import { decideReview, reviewHistory } from "../src/server/reels/reviews";

// CI's disposable PostgreSQL service only; no production DB is ever inferred.
const url = process.env.STUDIO_TEST_DATABASE_URL;
describe.skipIf(!url)("native PostgreSQL runtime integration", () => {
  let admin: Database;
  let runtime: Database;
  const identity = {
    workspaceId: "11111111-1111-4111-8111-111111111111",
    userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  };
  beforeAll(async () => {
    if (!url || new URL(url).pathname !== "/studio_test")
      throw new Error("DISPOSABLE_STUDIO_TEST_DATABASE_REQUIRED");
    admin = await openPostgres(url, true);
    await migrate(admin);
    await admin.exec(await fixtureSql());
    const password = randomBytes(24).toString("hex");
    await admin.exec(
      `CREATE ROLE studio_runtime_ci LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${escapeLiteral(password)}; GRANT studio_runtime TO studio_runtime_ci`,
    );
    const runtimeUrl = new URL(url);
    runtimeUrl.username = "studio_runtime_ci";
    runtimeUrl.password = password;
    runtime = await openPostgres(runtimeUrl.toString());
  });
  afterAll(async () => {
    await runtime?.close();
    if (admin) {
      await admin.exec("DROP ROLE IF EXISTS studio_runtime_ci");
      await admin.close();
    }
  });
  it("rejects an admin/superuser connection as a runtime connection", async () => {
    await expect(openPostgres(url ?? "")).rejects.toThrow(
      "UNSAFE_DATABASE_ROLE",
    );
  });
  it("the non-owner login cannot read before a verified workspace transaction", async () => {
    expect(
      (await runtime.query("SELECT * FROM studio.channels")).rows,
    ).toHaveLength(0);
    expect(
      (
        await withWorkspace(runtime, identity, (tx) =>
          tx.query("SELECT * FROM studio.channels"),
        )
      ).rows,
    ).toHaveLength(2);
    expect(
      (await runtime.query("SELECT * FROM studio.channels")).rows,
    ).toHaveLength(0);
  });
  it("pool transactions isolate two simultaneous workspace identities", async () => {
    const other = {
      workspaceId: "22222222-2222-4222-8222-222222222222",
      userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    };
    const [a, b] = await Promise.all([
      withWorkspace(runtime, identity, (tx) =>
        tx.query("SELECT workspace_id FROM studio.channels"),
      ),
      withWorkspace(runtime, other, (tx) =>
        tx.query("SELECT workspace_id FROM studio.channels"),
      ),
    ]);
    expect(a.rows.every((r) => r.workspace_id === identity.workspaceId)).toBe(
      true,
    );
    expect(b.rows.every((r) => r.workspace_id === other.workspaceId)).toBe(
      true,
    );
    expect(a.rows).toHaveLength(2);
    expect(b.rows).toHaveLength(1);
  });
  it("the runtime login cannot create tables or use migration metadata", async () => {
    await expect(
      runtime.query("CREATE TABLE studio.denied(id int)"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      runtime.query("SELECT * FROM studio_migrations.applied"),
    ).rejects.toThrow(/permission denied/);
  });
  it("the non-owner login persists and revokes an actual operator session", async () => {
    const owner = await newOwner(randomBytes(24).toString("base64url"));
    await provisionWorkspace(admin, owner, "Native session workspace");
    const env = {
      STUDIO_SESSION_SECRET: randomBytes(32).toString("base64url"),
      STUDIO_ORIGIN: "https://studio.example",
    };
    const { token } = await createSession(runtime, owner, env);
    expect(
      await withSession(runtime, token, owner, async (_tx, id) => id.role, env),
    ).toBe("admin");
    await withSession(runtime, token, owner, revokeSession, env);
    await expect(
      withSession(runtime, token, owner, async () => true, env),
    ).rejects.toThrow("UNAUTHENTICATED");
  });
  it("serializes concurrent policy edits using real PostgreSQL row locks", async () => {
    const owner = await newOwner(randomBytes(24).toString("base64url"));
    await provisionWorkspace(admin, owner, "Native channel workspace");
    const identity = {
      ...owner,
      role: "admin" as const,
      sessionId: randomUUID(),
    };
    const channel = await withWorkspace(runtime, identity, (tx) =>
      createChannel(tx, identity, {
        name: channelPresets[0].name,
        policy: channelPresets[0].policy,
      }),
    );
    const input = { expectedRevision: 1, policy: channelPresets[1].policy };
    const results = await Promise.allSettled([
      withWorkspace(runtime, identity, (tx) =>
        revisePolicy(tx, identity, channel.id, input),
      ),
      withWorkspace(runtime, identity, (tx) =>
        revisePolicy(tx, identity, channel.id, input),
      ),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      (results.find((r) => r.status === "rejected") as PromiseRejectedResult)
        .reason.message,
    ).toBe("CONFLICT");
    expect(
      (
        await withWorkspace(runtime, identity, (tx) =>
          getChannel(tx, channel.id),
        )
      ).activePolicy?.version,
    ).toBe(2);
  });
  it("serializes review decisions and grants append-only event writes to the runtime login", async () => {
    const owner = await newOwner(randomBytes(24).toString("base64url"));
    await provisionWorkspace(admin, owner, "Native reviews");
    const identity = {
      ...owner,
      role: "admin" as const,
      sessionId: randomUUID(),
    };
    const channel = await withWorkspace(runtime, identity, (tx) =>
      createChannel(tx, identity, {
        name: "Reviews",
        policy: channelPresets[0].policy,
      }),
    );
    const artifact = {
      workspaceId: owner.workspaceId,
      channelId: channel.id,
      renderKey: randomBytes(32).toString("hex"),
      videoHash: randomBytes(32).toString("hex"),
      parentKey: null,
    };
    const decide = () =>
      withWorkspace(runtime, identity, (tx) =>
        decideReview(tx, identity, artifact, {
          action: "approve",
          watched: true,
          expectedRevision: 0,
        }),
      );
    const results = await Promise.allSettled([decide(), decide()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(
      await withWorkspace(runtime, identity, (tx) =>
        reviewHistory(tx, channel.id, artifact.renderKey),
      ),
    ).toHaveLength(1);
    await expect(
      withWorkspace(runtime, identity, (tx) =>
        tx.query("UPDATE studio.reel_review_events SET feedback='changed'"),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});
