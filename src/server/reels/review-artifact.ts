import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { StudioError } from "../errors";
import { verifyToonArtifact } from "../instatoon/production";
import { privateFile } from "./files";
import { receiptSchema, reelDirectory } from "./library";
import { reelSchema } from "./manifest";
import { sha256 } from "./render";

export type ReviewArtifact = {
  renderKey: string;
  workspaceId: string;
  channelId: string;
  videoHash: string;
  parentKey: string | null;
};
/** Re-read the exact output, manifest, and snapshotted evidence at decision time. */
export async function loadReviewArtifact(
  workspaceId: string,
  channelId: string,
  renderKey: string,
  root = "private/reels",
): Promise<ReviewArtifact> {
  reelDirectory(workspaceId, channelId, renderKey);
  const path = async (name: string) =>
    privateFile(root, join(workspaceId, channelId, renderKey, name));
  try {
    const raw = JSON.parse(await readFile(await path("manifest.json"), "utf8"));
    if (raw?.schemaVersion === 2 && raw?.concept === "instatoon")
      return await verifyToonArtifact(workspaceId, channelId, renderKey, root);
    const m = reelSchema.parse(raw);
    const r = receiptSchema.parse(
      JSON.parse(await readFile(await path("receipt.json"), "utf8")),
    );
    const manifestHash = createHash("sha256")
      .update(JSON.stringify(m))
      .digest("hex");
    if (
      manifestHash !== renderKey ||
      r.id !== renderKey ||
      r.workspaceId !== workspaceId ||
      m.workspaceId !== workspaceId ||
      r.channelId !== channelId ||
      m.channelId !== channelId ||
      r.durationMs !== m.timeline.durationMs
    )
      throw new StudioError("REVIEW_ARTIFACT_CHANGED");
    const files: [string, string][] = [
      ["video.mp4", r.sha256],
      ["source.media", m.source.file.sha256],
      ["voice.media", m.narration.file.sha256],
      ["source-rights", m.source.rights.evidenceHash],
      ["voice-rights", m.narration.rights.evidenceHash],
    ];
    if (m.source.match)
      files.push(["product-match", m.source.match.evidence.sha256]);
    for (const [name, hash] of files) {
      const file = await path(name);
      if (
        (await stat(file)).size > 512 * 1024 * 1024 ||
        (await sha256(file)) !== hash
      )
        throw new StudioError("REVIEW_ARTIFACT_CHANGED");
    }
    return {
      renderKey,
      workspaceId,
      channelId,
      videoHash: r.sha256,
      parentKey: m.revisionOf ?? null,
    };
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw new StudioError("REVIEW_ARTIFACT_UNAVAILABLE");
  }
}
