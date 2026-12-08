import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createPlan,
  illustrationSvg,
  planSchema,
} from "../src/server/instatoon/production";
import { createProductionProvider } from "../supabase/functions/instatoon-phase1/production";

const episode = {
  id: randomUUID(),
  episode_no: 2,
  title: "테스트 이야기",
  synopsis: "합성 경험담 테스트",
  character_id: randomUUID(),
};
const character = {
  id: episode.character_id,
  name: "다해",
  slug: "dahae",
  style: {
    hair: "긴 다크 브라운 웨이브",
    eyes: "작은 검은 타원형 점눈",
    outfit: "아이보리 니트, 짙은 갈색 바지",
    art: "따뜻한 크림/베이지, 갈색 외곽선",
  },
};
describe("instatoon production", () => {
  it("preserves the confirmed episode, captions and character; never invents missing scenes", () => {
    const plan = createPlan(episode, character, [
      {
        episode_id: episode.id,
        scene_no: 1,
        caption: "테스트 문장",
        duration_seconds: 3,
      },
      {
        episode_id: episode.id,
        scene_no: 2,
        caption: "두 번째 문장",
        duration_seconds: 3,
      },
    ]);
    expect(plan.episodeNo).toBe(2);
    expect(plan.scenes.map((s) => s.caption)).toEqual([
      "테스트 문장",
      "두 번째 문장",
    ]);
    expect(plan.scenes[0].imagePrompt).toContain("긴 다크 브라운 웨이브");
    expect(() => createPlan(episode, character, [])).toThrow();
    expect(() =>
      createPlan(episode, { ...character, id: randomUUID() }, []),
    ).toThrow();
  });
  it("rejects malformed timeline/ASS injection and escapes drawing text", () => {
    const p = createPlan(episode, character, [
      {
        episode_id: episode.id,
        scene_no: 1,
        caption: "합성",
        duration_seconds: 3,
      },
    ]);
    expect(
      planSchema.safeParse({
        ...p,
        scenes: [{ ...p.scenes[0], caption: "{injection}" }],
      }).success,
    ).toBe(false);
    const svg = illustrationSvg(
      { ...p, character: { ...p.character, name: "<script>" } },
      0,
    );
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("#4c3027");
    expect(svg).not.toContain("테스트 문장");
  });
  it("does not try paid fallback or leak malformed/missing credentials", async () => {
    let calls = 0;
    const provider = createProductionProvider({
      serviceKey: "fake",
      getSecret: () => "bad\nkey",
      fetcher: async () => {
        calls++;
        return Response.json([
          {
            model_id: "test-model",
            purpose: "script",
            verified_free: true,
            config: { secret_name: "TEST" },
          },
        ]);
      },
    });
    const result = await provider({ action: "test" });
    expect(JSON.stringify(result)).not.toContain("bad");
    expect(result).toMatchObject({
      status: "tested",
      results: [{ status: "invalid_secret_format" }],
    });
    expect(calls).toBe(1); // only the model registry read
  });
});
it("tests real inference contract with a synthetic prompt and never retries a failed model", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const provider = createProductionProvider({
    serviceKey: "TEST-KEY",
    getSecret: () => "TEST-CREDENTIAL",
    fetcher: async (url, init) => {
      calls.push({
        url: String(url),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      if (String(url).includes("/rest/v1/"))
        return Response.json([
          {
            model_id: "test/model",
            purpose: "script",
            verified_free: true,
            config: { secret_name: "TEST" },
          },
        ]);
      return Response.json({ error: "synthetic failure" }, { status: 402 });
    },
  });
  const result = await provider({ action: "test" });
  expect(result).toMatchObject({
    paidFallback: false,
    results: [
      { status: "inference_failed", httpStatus: 402, inferenceVerified: false },
    ],
  });
  expect(calls).toHaveLength(2);
  expect(calls[1].body).toMatchObject({
    messages: [{ role: "user", content: "Reply with OK only." }],
    stream: false,
  });
});
it.runIf(process.env.REEL_INTEGRATION === "1")(
  "renders synthetic toon scenes and rejects changed artwork at review time",
  async () => {
    const { mkdtemp, rm, writeFile } = await import("node:fs/promises"),
      { tmpdir } = await import("node:os"),
      { join } = await import("node:path");
    const { renderToon, verifyToonArtifact } = await import(
      "../src/server/instatoon/production"
    );
    const root = await mkdtemp(join(tmpdir(), "toon-test-")),
      workspace = randomUUID(),
      channel = randomUUID();
    try {
      const plan = createPlan(episode, character, [
        {
          episode_id: episode.id,
          scene_no: 1,
          caption: "합성 장면 하나",
          duration_seconds: 2,
        },
        {
          episode_id: episode.id,
          scene_no: 2,
          caption: "합성 장면 둘",
          duration_seconds: 2,
        },
      ]);
      const receipt = await renderToon(plan, workspace, channel, root);
      expect(receipt.durationMs).toBe(4000);
      expect(receipt.nvidiaImageGenerated).toBe(false);
      expect(receipt.humanReview).toBe("pending");
      expect(
        await verifyToonArtifact(workspace, channel, receipt.id, root),
      ).toMatchObject({ videoHash: receipt.sha256 });
      await writeFile(
        join(root, workspace, channel, receipt.id, "scene-1.svg"),
        "changed",
      );
      await expect(
        verifyToonArtifact(workspace, channel, receipt.id, root),
      ).rejects.toThrow("REVIEW_ARTIFACT_CHANGED");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  90000,
);
it("formats real episode identity and removes model placeholder hashtags", async () => {
  const { formatEpisodePost } = await import(
    "../src/server/instatoon/production"
  );
  const post = formatEpisodePost(
    0,
    "합성 제목",
    "합성 본문\n#시리즈이름 #캐릭터이름",
    "합성 시리즈",
    "합성 주인공",
  );
  expect(post).toContain("EP.00 합성 제목");
  expect(post).not.toContain("#시리즈이름");
  expect(post).not.toContain("#캐릭터이름");
  expect(post).toContain("#합성시리즈 #합성주인공");
  expect(
    formatEpisodePost(0, "합성 제목", post, "합성 시리즈", "합성 주인공"),
  ).toBe(post);
});
