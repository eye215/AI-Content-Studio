import { describe, expect, it } from "vitest";
import { isBubbleScript, scriptSchema } from "../src/server/production/studio";

describe("instatoon (speech bubble) scripts", () => {
  const scene = (caption: string, badge = "PM 07:00") => ({
    caption,
    badge,
    narration: "",
    visual: "the main character at a desk",
  });
  it("accepts panels without narration and keeps badge + episode", () => {
    const s = scriptSchema.parse({
      topic: "t",
      title: "t",
      episode: 4,
      scenes: [scene("아… 출근하기 싫다…"), scene("드디어 퇴근이다!!!", "")],
    });
    expect(s.episode).toBe(4);
    expect(s.scenes[0].badge).toBe("PM 07:00");
    expect(isBubbleScript(s)).toBe(true);
  });
  it("narrated scripts stay narrated", () => {
    const s = scriptSchema.parse({
      topic: "t",
      title: "t",
      scenes: [
        { caption: "a", narration: "설명", visual: "v" },
        { caption: "b", narration: "설명2", visual: "v" },
      ],
    });
    expect(s.scenes[0].badge).toBe("");
    expect(isBubbleScript(s)).toBe(false);
  });
});

describe("image neuron budget", () => {
  it("prices klein 4B below schnell, as measured", async () => {
    const { imageNeurons, NEURON_BUDGET } = await import(
      "../src/server/production/studio"
    );
    expect(imageNeurons("@cf/black-forest-labs/flux-2-klein-4b")).toBe(110);
    expect(imageNeurons("@cf/black-forest-labs/flux-1-schnell")).toBe(326);
    expect(Math.floor(NEURON_BUDGET / 110)).toBeGreaterThanOrEqual(80);
  });
});
