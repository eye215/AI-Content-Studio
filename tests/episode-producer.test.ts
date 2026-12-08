import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createEpisodeProducer } from "../supabase/functions/instatoon-phase1/episode-production";

const episodeId = randomUUID(),
  characterId = randomUUID();
function fixture(free = true, providerStatus = 200) {
  const calls: {
    url: string;
    body: {
      model?: string;
      chat_template_kwargs?: { enable_thinking?: boolean };
      model_mode?: string;
      resolution?: string;
    } | null;
  }[] = [];
  const secrets: string[] = [];
  const run = createEpisodeProducer({
    serviceKey: "TEST",
    getSecret: (n) => {
      secrets.push(n);
      return "TEST-NVIDIA";
    },
    fetcher: async (url, init) => {
      const u = String(url),
        body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: u, body });
      if (u.includes("ai_models?"))
        return Response.json([
          {
            model_id: new URL(u).searchParams.get("model_id")?.slice(3),
            verified_free: free,
          },
        ]);
      if (u.includes("characters?"))
        return Response.json([
          {
            id: characterId,
            name: "合成キャラクター",
            style: { hair: "synthetic" },
          },
        ]);
      if (u.includes("episodes?"))
        return Response.json([
          {
            id: episodeId,
            episode_no: 0,
            character_id: characterId,
            title: "합성 에피소드",
            synopsis: "합성 설명",
          },
        ]);
      if (u.includes("scenes?")) return Response.json([]);
      if (providerStatus !== 200)
        return Response.json(
          { error: "private upstream detail" },
          { status: providerStatus },
        );
      if (u.includes("/cosmos/"))
        return Response.json({
          b64_image: "TESTIMAGE",
          b64_video: "TESTVIDEO",
        });
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                scenes: [
                  {
                    sceneNo: 1,
                    caption: "합성",
                    durationSeconds: 3,
                    imagePrompt: "synthetic",
                    direction: "desk",
                  },
                ],
              }),
            },
          },
        ],
      });
    },
  });
  return { run, calls, secrets };
}
it("invokes only the selected task model and leaves synthetic tests free of private source reads", async () => {
  const { run, calls } = fixture();
  expect(await run({ action: "test", task: "post" })).toMatchObject({
    status: "inference_succeeded",
    model: "nvidia/nemotron-3.5-bolt-e4b",
  });
  expect(calls).toHaveLength(2);
  expect(calls[1].body?.model).toBe("nvidia/nemotron-3.5-bolt-e4b");
  expect(calls.some((c) => /characters|episodes|scenes/.test(c.url))).toBe(
    false,
  );
});
it("blocks unverified free status before secret lookup or source transmission", async () => {
  const f = fixture(false);
  expect(await f.run({ action: "storyboard", episodeId })).toMatchObject({
    status: "free_model_not_verified",
  });
  expect(f.calls).toHaveLength(1);
  expect(f.secrets).toEqual([]);
});
it("uses Lightning for source-grounded storyboard and never calls the other seven models", async () => {
  const f = fixture();
  const result = await f.run({ action: "storyboard", episodeId });
  expect(result).toMatchObject({
    status: "generated",
    task: "storyboard",
    model: "nvidia/nemotron-3.5-lightning-30b-a3b",
  });
  const outgoing = f.calls.filter((c) => c.url.includes("nvidia.com"));
  expect(outgoing).toHaveLength(1);
  expect(outgoing[0].body?.chat_template_kwargs?.enable_thinking).toBe(false);
  expect(f.secrets).toEqual(["NVIDIA_AI_API_KEY"]);
});
it("uses the documented Cosmos image endpoint and no unsupported seed/reference-image field", async () => {
  const f = fixture();
  expect(await f.run({ action: "character_image" })).toMatchObject({
    status: "generated",
    model: "nvidia/cosmos3-nano",
  });
  const outgoing = f.calls.find((c) => c.url.includes("/cosmos/"));
  expect(outgoing?.body).toMatchObject({
    model_mode: "text2image",
    resolution: "720_9_16",
  });
  expect(outgoing?.body).not.toHaveProperty("seed");
  expect(outgoing?.body).not.toHaveProperty("reference_images");
});
it("preserves provider failure and never falls back or leaks upstream details", async () => {
  const f = fixture(true, 422),
    result = await f.run({ action: "character_image" });
  expect(result).toMatchObject({ status: "provider_422", paidFallback: false });
  expect(f.calls.filter((c) => c.url.includes("nvidia.com"))).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain("private upstream detail");
});
it("rejects invalid backup choices before any network or secret operation", async () => {
  const f = fixture();
  expect(
    await f.run({ action: "scene_video", alternative: "glm" }),
  ).toMatchObject({ status: "invalid_request" });
  expect(f.calls).toEqual([]);
  expect(f.secrets).toEqual([]);
});
