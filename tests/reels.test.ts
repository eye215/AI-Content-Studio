import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { privateFile } from "../src/server/reels/files";
import { byteRange, reelDirectory } from "../src/server/reels/library";
import { reelSchema } from "../src/server/reels/manifest";
import { mediaCommand, renderReel, sha256 } from "../src/server/reels/render";
import { loadReviewArtifact } from "../src/server/reels/review-artifact";

const root = await mkdtemp(join(tmpdir(), "studio-reels-"));
afterAll(() => rm(root, { recursive: true, force: true }));
const evidence = join(root, "rights.txt");
await writeFile(
  evidence,
  "Synthetic regression fixture only. Not commercial footage or product evidence.",
);
const proof = { path: "rights.txt", sha256: await sha256(evidence) };
const grant = {
  id: randomUUID(),
  version: 1,
  evidenceHash: proof.sha256,
  state: "verified",
  commercialAllowed: true,
  editAllowed: true,
  redistributionAllowed: true,
  platforms: ["instagram"],
  territories: ["KR"],
  expiresAt: null,
  evidence: proof,
  reviewer: "TEST ONLY",
};
const assetId = randomUUID();
function input() {
  return {
    schemaVersion: 1,
    workspaceId: randomUUID(),
    channelId: randomUUID(),
    product: {
      id: "TEST-ONLY",
      url: "https://example.com/product",
      affiliateUrl: "https://example.com/affiliate",
      facts: [{ text: "TEST ONLY", evidenceUrl: "https://example.com/facts" }],
    },
    source: {
      file: { path: "source.mp4", sha256: "0".repeat(64) },
      url: "https://example.com/fixture",
      productId: "TEST-ONLY",
      match: { verified: true, reviewer: "TEST ONLY", evidence: proof },
      rights: grant,
    },
    narration: {
      file: { path: "voice.wav", sha256: "0".repeat(64) },
      transcript: "테스트 영상입니다",
      rights: { ...grant, id: randomUUID() },
    },
    brand: "테스트 전용",
    title: "렌더 회귀 검사",
    disclosure: "광고 · 제휴 링크를 통한 구매 시 수수료를 받을 수 있습니다",
    timeline: {
      schemaVersion: 1,
      contentVersionId: randomUUID(),
      width: 1080,
      height: 1920,
      fps: 30,
      durationMs: 15000,
      template: "product-discovery",
      clips: [
        {
          assetId,
          rightsRecordId: grant.id,
          inMs: 0,
          outMs: 7500,
          sourceDurationMs: 15000,
          kind: "real-footage",
          speed: 1,
        },
        {
          assetId,
          rightsRecordId: grant.id,
          inMs: 7500,
          outMs: 15000,
          sourceDurationMs: 15000,
          kind: "real-footage",
          speed: 1,
        },
      ],
      narrationAssetId: randomUUID(),
      captions: [
        { startMs: 0, endMs: 7500, text: "실상품이 아닌 렌더 테스트입니다" },
        {
          startMs: 7500,
          endMs: 15000,
          text: "테스트 결과를 게시하지 않습니다",
        },
      ],
    },
  };
}
describe("reel input gates", () => {
  it("rejects unknown rights, expired rights, changed product, unsafe captions and overlong reels", () => {
    const m = input();
    expect(reelSchema.safeParse(m).success).toBe(true);
    expect(
      reelSchema.safeParse({
        ...m,
        source: { ...m.source, rights: { ...grant, state: "pending" } },
      }).success,
    ).toBe(false);
    expect(
      reelSchema.safeParse({
        ...m,
        source: {
          ...m.source,
          rights: { ...grant, expiresAt: "2020-01-01T00:00:00Z" },
        },
      }).success,
    ).toBe(false);
    expect(
      reelSchema.safeParse({
        ...m,
        source: { ...m.source, productId: "other" },
      }).success,
    ).toBe(false);
    expect(reelSchema.safeParse({ ...m, brand: "{injection}" }).success).toBe(
      false,
    );
    expect(
      reelSchema.safeParse({
        ...m,
        timeline: { ...m.timeline, durationMs: 31000 },
      }).success,
    ).toBe(false);
  });
  it("rejects path traversal and isolates workspace paths", async () => {
    await expect(privateFile(root, "../")).rejects.toThrow();
    expect(() =>
      reelDirectory(randomUUID(), randomUUID(), "../secret"),
    ).toThrow();
  });
  it("supports valid ranges and rejects malformed requests", () => {
    expect(byteRange("bytes=10-19", 100)).toEqual({
      start: 10,
      end: 19,
      partial: true,
    });
    expect(byteRange("bytes=-10", 100)).toEqual({
      start: 90,
      end: 99,
      partial: true,
    });
    for (const r of [
      "bytes=100-",
      "bytes=5-1",
      "bytes=-0",
      "bytes=0-1,3-4",
      "invalid",
    ])
      expect(byteRange(r, 100)).toBeNull();
  });
});
it.runIf(process.env.REEL_INTEGRATION === "1")(
  "encodes and fully decodes a real 1080x1920 MP4; never marks it published",
  async () => {
    await mediaCommand("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=270x480:rate=30",
      "-t",
      "15",
      "-c:v",
      "libx264",
      "-threads",
      "2",
      "-y",
      join(root, "source.mp4"),
    ]);
    await mediaCommand("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=48000",
      "-t",
      "15",
      "-y",
      join(root, "voice.wav"),
    ]);
    const m = input();
    m.source.file.sha256 = await sha256(join(root, "source.mp4"));
    m.narration.file.sha256 = await sha256(join(root, "voice.wav"));
    const result = await renderReel(m, root, join(root, "output"));
    expect(result.status).toBe("rendered");
    const editorialRender = await renderReel(
      {
        ...m,
        concept: "commentary",
        product: undefined,
        source: { ...m.source, productId: undefined, match: undefined },
        disclosure: "",
        editorial: {
          thesis:
            "생활 속 원리를 출처와 함께 설명하는 한국어 해설 테스트입니다.",
          originalContribution:
            "원본에서 확인한 내용을 독창적인 비교와 해설로 전달합니다.",
          facts: [
            {
              text: "테스트 사실",
              evidenceUrl: "https://example.com/evidence",
            },
          ],
        },
        timeline: { ...m.timeline, template: "educational-explainer" },
      },
      root,
      join(root, "output"),
    );
    expect(editorialRender.status).toBe("rendered");

    expect(result.publication.status).toBe("blocked");
    await expect(renderReel(m, root, join(root, "output"))).rejects.toThrow(
      "RENDER_EXISTS_OR_IN_PROGRESS",
    );
    const wrong = input();
    await expect(renderReel(wrong, root, join(root, "output"))).rejects.toThrow(
      "INPUT_HASH_MISMATCH",
    );
    // Keep an explicitly labelled engineering artifact for local playback, never in the product library.
    const dest = join(process.cwd(), "artifacts/reel-regression");
    await mkdir(dest, { recursive: true });
    const out = join(root, "output", m.workspaceId, m.channelId, result.id);
    for (const name of [
      "video.mp4",
      "cover.jpg",
      "receipt.json",
      "manifest.json",
      "source.media",
      "voice.media",
      "source-rights",
      "voice-rights",
      "product-match",
    ])
      await writeFile(join(dest, name), await readFile(join(out, name)));
    expect(
      await loadReviewArtifact(
        m.workspaceId,
        m.channelId,
        result.id,
        join(root, "output"),
      ),
    ).toMatchObject({ videoHash: result.sha256, parentKey: null });
    await writeFile(join(out, "source-rights"), "Changed evidence");
    await expect(
      loadReviewArtifact(
        m.workspaceId,
        m.channelId,
        result.id,
        join(root, "output"),
      ),
    ).rejects.toThrow("REVIEW_ARTIFACT_CHANGED");
    await writeFile(
      join(out, "source-rights"),
      await readFile(join(dest, "source-rights")),
    );
    await writeFile(join(out, "video.mp4"), "Changed output");
    await expect(
      loadReviewArtifact(
        m.workspaceId,
        m.channelId,
        result.id,
        join(root, "output"),
      ),
    ).rejects.toThrow("REVIEW_ARTIFACT_CHANGED");
  },
  180_000,
);

it("allows commentary without a product or affiliate link but requires original editorial evidence", () => {
  const m = input();
  const commentary = {
    ...m,
    concept: "commentary",
    product: undefined,
    source: { ...m.source, productId: undefined, match: undefined },
    disclosure: "",
    editorial: {
      thesis:
        "일상 도구의 원리를 근거와 함께 설명하는 독창적인 한국어 해설입니다.",
      originalContribution:
        "원본 장면의 동작을 분석하고 별도의 비교와 설명을 덧붙입니다.",
      facts: [
        { text: "검증할 사실", evidenceUrl: "https://example.com/evidence" },
      ],
    },
    timeline: { ...m.timeline, template: "educational-explainer" },
  };
  expect(reelSchema.safeParse(commentary).success).toBe(true);
  expect(
    reelSchema.safeParse({ ...commentary, editorial: undefined }).success,
  ).toBe(false);
  expect(reelSchema.safeParse({ ...m, product: undefined }).success).toBe(
    false,
  );
});
