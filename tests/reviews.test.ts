import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { channelPresets } from "../src/domain/channel";
import { newOwner, provisionWorkspace } from "../src/server/auth/owner";
import type { SessionIdentity } from "../src/server/auth/session";
import { createChannel, updateChannel } from "../src/server/channels";
import {
  type Database,
  openEmbedded,
  withWorkspace,
} from "../src/server/db/database";
import { migrate } from "../src/server/db/migrations";
import type { ReviewArtifact } from "../src/server/reels/review-artifact";
import {
  decideReview,
  listReviews,
  reviewHistory,
  reviewProgress,
} from "../src/server/reels/reviews";

let db: Database;
let identity: SessionIdentity;
let channelId: string;
const hash = () => randomBytes(32).toString("hex");
const run = <T>(fn: Parameters<typeof withWorkspace<T>>[2]) =>
  withWorkspace(db, identity, fn);
const approve = (expectedRevision = 0) => ({
  action: "approve",
  expectedRevision,
  watched: true,
});
const changes = (expectedRevision = 0) => ({
  action: "request_changes",
  expectedRevision,
  feedback: "첫 3초를 줄이고 목소리를 밝게 바꿔줘",
});
const artifact = (extra: Partial<ReviewArtifact> = {}): ReviewArtifact => ({
  workspaceId: identity.workspaceId,
  channelId,
  renderKey: hash(),
  videoHash: hash(),
  parentKey: null,
  ...extra,
});
beforeAll(async () => {
  db = await openEmbedded();
  await migrate(db);
  const owner = await newOwner("disposable-review-test-password");
  await provisionWorkspace(db, owner, "Review tests");
  identity = { ...owner, sessionId: randomUUID(), role: "admin" };
  channelId = (
    await run((tx) =>
      createChannel(tx, identity, {
        name: "Review",
        policy: channelPresets[0].policy,
      }),
    )
  ).id;
});
afterAll(() => db.close());

it("requires watching confirmation and admin for approval; viewers cannot request changes", async () => {
  const a = artifact();
  await expect(
    run((tx) =>
      decideReview(tx, identity, a, { ...approve(), watched: false }),
    ),
  ).rejects.toThrow("INVALID_REQUEST");
  await expect(
    run((tx) =>
      decideReview(tx, { ...identity, role: "editor" }, a, approve()),
    ),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    run((tx) =>
      decideReview(tx, { ...identity, role: "viewer" }, a, changes()),
    ),
  ).rejects.toThrow("FORBIDDEN");
});
it("saves feedback, requires a changed revision, preserves history and never enables publication", async () => {
  const a = artifact();
  await run((tx) => decideReview(tx, identity, a, changes()));
  await expect(
    run((tx) => decideReview(tx, identity, a, approve(1))),
  ).rejects.toThrow("NEW_REVISION_REQUIRED");
  await expect(
    run((tx) =>
      decideReview(
        tx,
        identity,
        artifact({ parentKey: a.renderKey, videoHash: a.videoHash }),
        approve(),
      ),
    ),
  ).rejects.toThrow("REVISION_PARENT_INVALID");
  const child = artifact({ parentKey: a.renderKey });
  expect(
    await run((tx) => decideReview(tx, identity, child, approve())),
  ).toMatchObject({ state: "approved", publication: "disabled" });
  expect(
    (await run((tx) => reviewHistory(tx, channelId, child.renderKey))).map(
      (e) => e.action,
    ),
  ).toEqual(["changes_requested", "superseded", "approved"]);
  const parent = (await run(listReviews)).find(
    (r) => r.renderKey === a.renderKey,
  );
  if (!parent) throw new Error("Missing parent");
  await expect(
    run((tx) => decideReview(tx, identity, a, approve(parent.revision))),
  ).rejects.toThrow("REVIEW_SUPERSEDED");
  await expect(
    run((tx) =>
      decideReview(
        tx,
        identity,
        artifact({ parentKey: a.renderKey }),
        approve(),
      ),
    ),
  ).rejects.toThrow("REVISION_PARENT_INVALID");
  expect(
    (
      await run((tx) =>
        tx.query<{ publish_enabled: boolean }>(
          "SELECT publish_enabled FROM studio.channels WHERE id=$1",
          [channelId],
        ),
      )
    ).rows[0].publish_enabled,
  ).toBe(false);
});
it("rejects stale double-clicks and hash changes; repeated approvals do not advance progress", async () => {
  const a = artifact();
  const results = await Promise.allSettled([
    run((tx) => decideReview(tx, identity, a, approve())),
    run((tx) => decideReview(tx, identity, a, approve())),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  const before = await run(reviewProgress);
  await run((tx) => decideReview(tx, identity, a, approve(1)));
  expect(await run(reviewProgress)).toEqual(before);
  await expect(
    run((tx) =>
      decideReview(tx, identity, { ...a, videoHash: hash() }, approve(2)),
    ),
  ).rejects.toThrow("REVIEW_ARTIFACT_CHANGED");
});
it("counts identical MP4 once even with another render manifest and caps progress at three", async () => {
  const existing = (await run(listReviews)).find((r) => r.state === "approved");
  if (!existing) throw new Error("Missing approved review");
  const before = await run(reviewProgress);
  await run((tx) =>
    decideReview(
      tx,
      identity,
      artifact({ videoHash: existing.videoHash }),
      approve(),
    ),
  );
  expect(await run(reviewProgress)).toEqual(before);
  for (let i = 0; i < 3; i++)
    await run((tx) => decideReview(tx, identity, artifact(), approve()));
  expect(await run(reviewProgress)).toEqual([{ channelId, approved: 3 }]);
  expect(
    (
      await run((tx) =>
        tx.query<{ paused: boolean }>("SELECT paused FROM studio.workspaces"),
      )
    ).rows[0].paused,
  ).toBe(true);
});
it("invalidates approval after channel changes and allows explicit re-review", async () => {
  const a = artifact();
  await run((tx) => decideReview(tx, identity, a, approve()));
  await run((tx) =>
    updateChannel(tx, identity, channelId, {
      expectedRevision: 1,
      name: "Revised channel",
    }),
  );
  expect(await run(reviewProgress)).toEqual([]);
  expect((await run(listReviews)).every((r) => !r.current)).toBe(true);
  await run((tx) => decideReview(tx, identity, a, approve(1)));
  expect(await run(reviewProgress)).toEqual([{ channelId, approved: 1 }]);
  await run((tx) => decideReview(tx, identity, a, changes(2)));
  expect(await run(reviewProgress)).toEqual([]);
});
it("isolates workspaces, retains immutable feedback, and rejects unrelated revision parents", async () => {
  const other = await newOwner("another-disposable-review-password");
  await provisionWorkspace(db, other, "Other");
  expect(await withWorkspace(db, other, listReviews)).toEqual([]);
  const a = artifact();
  await expect(
    withWorkspace(db, other, (tx) =>
      decideReview(
        tx,
        { ...other, sessionId: randomUUID(), role: "admin" },
        a,
        approve(),
      ),
    ),
  ).rejects.toThrow("NOT_FOUND");
  await expect(
    run((tx) =>
      tx.query("UPDATE studio.reel_review_events SET feedback='erased'"),
    ),
  ).rejects.toThrow(/permission denied/);
  await expect(
    run((tx) =>
      decideReview(tx, identity, artifact({ parentKey: hash() }), approve()),
    ),
  ).rejects.toThrow("REVISION_PARENT_INVALID");
});
