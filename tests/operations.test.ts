import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { channelPresets } from "../src/domain/channel";
import { newOwner, provisionWorkspace } from "../src/server/auth/owner";
import type { SessionIdentity } from "../src/server/auth/session";
import { createChannel } from "../src/server/channels";
import { listMappings, mapDestination } from "../src/server/connections";
import {
  type Database,
  openEmbedded,
  withWorkspace,
} from "../src/server/db/database";
import { migrate } from "../src/server/db/migrations";
import { videosSchema } from "../src/server/recommendations";
import {
  listResearch,
  reserveResearch,
  saveResearch,
} from "../src/server/research";

let db: Database;
let identity: SessionIdentity;
let channelId: string;
let secondId: string;
beforeAll(async () => {
  db = await openEmbedded();
  await migrate(db);
  const owner = await newOwner("disposable-test-password-only");
  await provisionWorkspace(db, owner, "Operations tests");
  identity = { ...owner, role: "admin", sessionId: randomUUID() };
  for (const [i, p] of channelPresets.entries()) {
    const c = await withWorkspace(db, identity, (tx) =>
      createChannel(tx, identity, { name: p.name, policy: p.policy }),
    );
    if (i === 0) channelId = c.id;
    else secondId = c.id;
  }
});
afterAll(() => db.close());
const run = <T>(fn: Parameters<typeof withWorkspace<T>>[2]) =>
  withWorkspace(db, identity, fn);
const destination = {
  profile: "test-profile",
  provider: "instagram" as const,
  handle: "test-handle",
  externalId: "test-external-id",
  connected: true,
  blocked: false,
};
describe("DB operations", () => {
  it("maps only verified identity, retains publish off and rejects cross-concept reuse", async () => {
    const input = {
      channelId,
      profile: destination.profile,
      expectedRevision: 1,
      action: "map" as const,
    };
    await expect(
      run((tx) =>
        mapDestination(tx, identity, input, {
          ...destination,
          externalId: null,
        }),
      ),
    ).rejects.toThrow("ACCOUNT_IDENTITY_UNVERIFIED");
    expect(
      await run((tx) => mapDestination(tx, identity, input, destination)),
    ).toMatchObject({ publishEnabled: false, revision: 2 });
    expect(await run(listMappings)).toHaveLength(1);
    await expect(
      run((tx) =>
        mapDestination(
          tx,
          identity,
          { ...input, channelId: secondId },
          destination,
        ),
      ),
    ).rejects.toThrow("ACCOUNT_ALREADY_MAPPED");
    await expect(
      run((tx) =>
        mapDestination(
          tx,
          { ...identity, role: "viewer" },
          { ...input, expectedRevision: 2 },
          destination,
        ),
      ),
    ).rejects.toThrow("FORBIDDEN");
  });
  it("bounds research, deduplicates candidates and keeps unknown revenue null", async () => {
    const reserved = await run((tx) =>
      reserveResearch(tx, identity, channelId),
    );
    await expect(
      run((tx) => reserveResearch(tx, identity, channelId)),
    ).rejects.toThrow("RESEARCH_COOLDOWN");
    const videos = videosSchema.parse({
      items: [
        {
          id: "abcdefghijk",
          snippet: {
            title: "생활용품 정리",
            description: "주방 도구",
            channelTitle: "TEST",
            publishedAt: "2026-12-01T00:00:00Z",
          },
          statistics: { viewCount: "1200" },
          status: { license: "creativeCommon" },
        },
      ],
    }).items;
    await run((tx) =>
      saveResearch(
        tx,
        identity,
        channelId,
        reserved.jobId,
        reserved.policyId,
        videos,
      ),
    );
    await run((tx) =>
      saveResearch(
        tx,
        identity,
        channelId,
        reserved.jobId,
        reserved.policyId,
        videos,
      ),
    );
    const items = await run((tx) => listResearch(tx, channelId));
    expect(items).toHaveLength(1);
    expect(items[0].estimatedRevenue).toBeNull();
    expect(items[0].canReuse).toBe(false);
  });
  it("rejects cross-workspace access", async () => {
    const owner = await newOwner("another-test-password-only");
    await provisionWorkspace(db, owner, "Other workspace");
    const other = { ...owner, role: "admin" as const, sessionId: randomUUID() };
    expect(await withWorkspace(db, other, listMappings)).toHaveLength(0);
    await expect(
      withWorkspace(db, other, (tx) => listResearch(tx, channelId)),
    ).rejects.toThrow("NOT_FOUND");
  });
});
