import { describe, expect, it } from "vitest";
import { imagePrompt, isToon } from "../src/server/production/studio";

const policy = (visual_style: string) =>
  ({
    channelId: "c",
    name: "brand",
    policyId: "p",
    concept: "",
    audience: "",
    tone: "",
    language: "ko",
    brand: { template: "explainer", production_policy: { visual_style } },
  }) as unknown as Parameters<typeof imagePrompt>[0];

describe("toon image prompts", () => {
  const toon = policy("따뜻한 손그림 인스타툰, 기존 캐릭터 보드 기준");
  it("detects toon brands and skips the photoreal diorama look", () => {
    expect(isToon(toon)).toBe(true);
    const prompt = imagePrompt(toon, "she reads a book on a sofa");
    expect(prompt).toContain("emoticon character style");
    expect(prompt).toContain("worn down");
    expect(prompt).not.toContain("tilt-shift");
  });
  it("ties all hair for practice scenes", () => {
    const prompt = imagePrompt(
      toon,
      "singing with hair tied in a high ponytail",
    );
    expect(prompt).toContain("one high ponytail");
    expect(prompt).not.toContain("worn down");
  });
  it("keeps the diorama look for other brands", () => {
    const photo = policy("cinematic realistic 3D miniature diorama");
    expect(isToon(photo)).toBe(false);
    expect(imagePrompt(photo, "a server room")).toContain("tilt-shift");
  });
});

describe("reference prompts", () => {
  it("keeps hair down by default and ties it for practice scenes", async () => {
    const { referencePrompt } = await import("../src/server/production/studio");
    expect(referencePrompt("she reads on a sofa")).toContain("worn down");
    expect(referencePrompt("singing, hair tied in a high ponytail")).toContain(
      "one high ponytail",
    );
  });
});
