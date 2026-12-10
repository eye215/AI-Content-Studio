import { describe, expect, it } from "vitest";
import { episodeFromCaption } from "../src/server/instagram";

describe("episodeFromCaption", () => {
  it("reads the episode number from common caption styles", () => {
    expect(episodeFromCaption("다 잘하고 싶은데요 EP.04 🎭")).toBe(4);
    expect(episodeFromCaption("EP03 주인공")).toBe(3);
    expect(episodeFromCaption("ep 12")).toBe(12);
    expect(episodeFromCaption("에피소드 2 #인스타툰")).toBe(2);
    expect(episodeFromCaption("오늘의 일상 #STEP1")).toBeNull();
    expect(episodeFromCaption(undefined)).toBeNull();
  });
});

describe("shortcode", () => {
  it("extracts the post code from shared links", async () => {
    const { shortcode } = await import("../src/server/manual-metrics");
    expect(
      shortcode("https://www.instagram.com/reel/DAbc123_x/?igsh=xyz"),
    ).toBe("DAbc123_x");
    expect(shortcode("https://instagram.com/p/Cq9Zz-1a/")).toBe("Cq9Zz-1a");
    expect(
      shortcode("https://www.instagram.com/dahae.toon/reel/DAbc123/"),
    ).toBe("DAbc123");
    expect(() => shortcode("https://www.instagram.com/dahae.toon/")).toThrow();
  });
});
