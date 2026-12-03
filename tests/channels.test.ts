import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { channelPresets } from "../src/domain/channel";
import {
  newOwner,
  type Owner,
  provisionWorkspace,
} from "../src/server/auth/owner";
import type { SessionIdentity } from "../src/server/auth/session";
import {
  accountStatus,
  type Channel,
  createChannel,
  getChannel,
  listChannels,
  policyHistory,
  revisePolicy,
  updateChannel,
} from "../src/server/channels";
import {
  type Database,
  openEmbedded,
  withWorkspace,
} from "../src/server/db/database";
import { migrate } from "../src/server/db/migrations";

let db: Database;
let owner: Owner;
let identity: SessionIdentity;
let first: Channel;
const password = randomBytes(24).toString("base64url");
beforeAll(async () => {
  db = await openEmbedded();
  await migrate(db);
  owner = await newOwner(password);
  await provisionWorkspace(db, owner, "채널 관리 테스트");
  identity = { ...owner, role: "admin", sessionId: randomUUID() };
});
afterAll(async () => {
  await db?.close();
});
const inWorkspace = <T>(fn: Parameters<typeof withWorkspace<T>>[2]) =>
  withWorkspace(db, identity, fn);
describe("actual channel creation, isolation and immutable policy versions", () => {
  it("creates two distinct concepts with their full policies and publishing off", async () => {
    const channels = [];
    for (const preset of channelPresets)
      channels.push(
        await inWorkspace((tx) =>
          createChannel(tx, identity, {
            name: preset.name,
            policy: preset.policy,
          }),
        ),
      );
    first = channels[0];
    expect(channels.map((c) => c.name)).toEqual(["발견.zip", "알아두는 생활"]);
    expect(channels[0].activePolicy?.policy).toEqual(channelPresets[0].policy);
    expect(channels[1].activePolicy?.policy).toEqual(channelPresets[1].policy);
    expect(
      channels.every(
        (c) => !c.publishEnabled && c.revision === 1 && c.status === "draft",
      ),
    ).toBe(true);
    expect(await inWorkspace(listChannels)).toHaveLength(2);
  });
  it("rejects a supplied workspace, publication flag, automatic approval and invalid timezone", async () => {
    const preset = channelPresets[0];
    const base = { name: preset.name, policy: preset.policy };
    for (const invalid of [
      { ...base, workspaceId: randomUUID() },
      { ...base, publishEnabled: true },
      { ...base, policy: { ...preset.policy, reviewMode: "automatic" } },
      {
        ...base,
        policy: {
          ...preset.policy,
          cadence: { ...preset.policy.cadence, timezone: "Unknown/Timezone" },
        },
      },
    ])
      await expect(
        inWorkspace((tx) => createChannel(tx, identity, invalid)),
      ).rejects.toThrow("INVALID_REQUEST");
    expect(await inWorkspace(listChannels)).toHaveLength(2);
  });
  it("does not expose or modify another workspace's channel even with a known UUID", async () => {
    const other = await newOwner(password);
    await provisionWorkspace(db, other, "분리된 공간");
    const actor = { ...other, sessionId: randomUUID(), role: "admin" as const };
    expect(await withWorkspace(db, actor, listChannels)).toHaveLength(0);
    await expect(
      withWorkspace(db, actor, (tx) => getChannel(tx, first.id)),
    ).rejects.toThrow("NOT_FOUND");
    await expect(
      withWorkspace(db, actor, (tx) =>
        updateChannel(tx, actor, first.id, {
          expectedRevision: 1,
          name: "침범",
        }),
      ),
    ).rejects.toThrow("NOT_FOUND");
  });
  it("denies viewer writes at the service boundary and at RLS with a forged role", async () => {
    const viewer = await newOwner(password);
    await provisionWorkspace(db, viewer, "읽기 전용 공간");
    await db.query(
      "UPDATE studio.memberships SET role='viewer' WHERE workspace_id=$1",
      [viewer.workspaceId],
    );
    const actor = {
      ...viewer,
      sessionId: randomUUID(),
      role: "viewer" as const,
    };
    const input = { name: "denied", policy: channelPresets[0].policy };
    await expect(
      withWorkspace(db, actor, (tx) => createChannel(tx, actor, input)),
    ).rejects.toThrow("FORBIDDEN");
    await expect(
      withWorkspace(db, actor, (tx) =>
        createChannel(tx, { ...actor, role: "admin" }, input),
      ),
    ).rejects.toThrow(/row-level security/);
  });
  it("revises the policy and preserves the original policy plus content reference", async () => {
    const original = await inWorkspace((tx) =>
      tx.query("SELECT * FROM studio.channel_policies WHERE id=$1", [
        first.activePolicy?.id,
      ]),
    );
    const content = await inWorkspace((tx) =>
      tx.query<{ id: string }>(
        "INSERT INTO studio.contents(workspace_id,channel_id,title,policy_id,fingerprint) VALUES($1,$2,'Existing draft',$3,'existing-policy-reference') RETURNING id",
        [owner.workspaceId, first.id, first.activePolicy?.id],
      ),
    );
    const revised = await inWorkspace((tx) =>
      revisePolicy(tx, identity, first.id, {
        expectedRevision: first.revision,
        policy: {
          ...channelPresets[0].policy,
          tone: "정확하고 친근하게 설명합니다.",
        },
      }),
    );
    expect(revised.activePolicy?.version).toBe(2);
    expect(revised.revision).toBe(2);
    const retained = await inWorkspace((tx) =>
      tx.query("SELECT * FROM studio.channel_policies WHERE id=$1", [
        first.activePolicy?.id,
      ]),
    );
    expect(retained.rows).toEqual(original.rows);
    const reference = await inWorkspace((tx) =>
      tx.query<{ policy_id: string }>(
        "SELECT policy_id FROM studio.contents WHERE id=$1",
        [content.rows[0].id],
      ),
    );
    expect(reference.rows[0].policy_id).toBe(first.activePolicy?.id);
    expect(await inWorkspace((tx) => policyHistory(tx, first.id))).toHaveLength(
      2,
    );
    first = revised;
  });
  it("rejects stale/concurrent edits without overwriting the winning revision", async () => {
    const input = {
      expectedRevision: first.revision,
      policy: channelPresets[0].policy,
    };
    const outcomes = await Promise.allSettled([
      inWorkspace((tx) => revisePolicy(tx, identity, first.id, input)),
      inWorkspace((tx) => revisePolicy(tx, identity, first.id, input)),
    ]);
    expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find(
      (r) => r.status === "rejected",
    ) as PromiseRejectedResult;
    expect(rejected.reason.message).toBe("CONFLICT");
    first = await inWorkspace((tx) => getChannel(tx, first.id));
    expect(first.revision).toBe(3);
  });
  it("archives without deleting policy, content or audit records and blocks new policy writes", async () => {
    const before = await inWorkspace((tx) => policyHistory(tx, first.id));
    first = await inWorkspace((tx) =>
      updateChannel(tx, identity, first.id, {
        expectedRevision: first.revision,
        status: "archived",
        name: "발견.zip 보관",
      }),
    );
    expect(first.status).toBe("archived");
    expect(first.publishEnabled).toBe(false);
    expect(await inWorkspace((tx) => policyHistory(tx, first.id))).toEqual(
      before,
    );
    await expect(
      inWorkspace((tx) =>
        revisePolicy(tx, identity, first.id, {
          expectedRevision: first.revision,
          policy: channelPresets[0].policy,
        }),
      ),
    ).rejects.toThrow("CONFLICT");
    expect(
      (
        await inWorkspace((tx) =>
          tx.query("SELECT id FROM studio.contents WHERE channel_id=$1", [
            first.id,
          ]),
        )
      ).rows,
    ).toHaveLength(1);
    const audit = await inWorkspace((tx) =>
      tx.query<{ redacted_details_json: unknown }>(
        "SELECT redacted_details_json FROM studio.audit_logs WHERE entity_id=$1",
        [first.id],
      ),
    );
    expect(audit.rows.length).toBeGreaterThanOrEqual(4);
    expect(
      audit.rows.every(
        (r) =>
          Object.keys(r.redacted_details_json as object).join(",") ===
          "revision",
      ),
    ).toBe(true);
  });
  it("reports only unconnected official platforms without inventing account identity or success", async () => {
    expect(await inWorkspace((tx) => accountStatus(tx, first.id))).toEqual([
      {
        provider: "youtube",
        state: "not_connected",
        oauthVerified: false,
        publishEnabled: false,
      },
      {
        provider: "instagram",
        state: "not_connected",
        oauthVerified: false,
        publishEnabled: false,
      },
    ]);
  });
  it("retains two actual channel concepts across closing and reopening the on-disk database", async () => {
    const temp = await mkdtemp(join(tmpdir(), "studio-channels-"));
    let disk: Database | undefined;
    try {
      disk = await openEmbedded(join(temp, "database"));
      await migrate(disk);
      const local = await newOwner(password);
      await provisionWorkspace(disk, local, "지속성 검증");
      const actor = {
        ...local,
        role: "admin" as const,
        sessionId: randomUUID(),
      };
      for (const preset of channelPresets)
        await withWorkspace(disk, actor, (tx) =>
          createChannel(tx, actor, {
            name: preset.name,
            policy: preset.policy,
          }),
        );
      await disk.close();
      disk = await openEmbedded(join(temp, "database"));
      const saved = await withWorkspace(disk, actor, listChannels);
      expect(saved).toHaveLength(2);
      expect(
        new Set(saved.map((c) => c.activePolicy?.policy.concept)).size,
      ).toBe(2);
    } finally {
      await disk?.close();
      const target = resolve(temp);
      if (
        target.startsWith(resolve(tmpdir()) + sep) &&
        basename(target).startsWith("studio-channels-")
      )
        await rm(target, { recursive: true, force: true });
    }
  });
});
