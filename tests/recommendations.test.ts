import { afterEach, describe, expect, it, vi } from "vitest";
import { channelPresets } from "../src/domain/channel";
import {
  recommend,
  searchYoutube,
  videosSchema,
} from "../src/server/recommendations";

const policy = channelPresets[0].policy;
const now = new Date("2026-12-06T12:00:00Z");
const response = {
  items: [
    {
      id: "abcdefghijk",
      snippet: {
        title: "생활용품 정리 방법",
        description: "주방 도구 분석",
        publishedAt: "2026-12-01T12:00:00Z",
        channelTitle: "Test only",
      },
      statistics: { viewCount: "10000", likeCount: "400" },
      status: { license: "creativeCommon" },
    },
  ],
};
const video = videosSchema.parse(response).items[0];
afterEach(() => vi.unstubAllGlobals());
describe("evidence-based recommendations", () => {
  it("uses observed counts without inventing earnings, comments or rights", () => {
    const r = recommend(video, policy, now);
    expect(r.views).toBe(10000);
    expect(r.comments).toBeNull();
    expect(r.estimatedRevenue).toBeNull();
    expect(r.canReuse).toBe(false);
    expect(r.averageDailyViews).toBe(2000);
    expect(r.recentViewsPerHour).toBeNull();
    expect(r.score).toBeGreaterThan(0);
  });
  it("measures growth only between valid observations", () => {
    expect(
      recommend(video, policy, now, {
        views: 7600,
        observedAt: "2026-12-05T12:00:00Z",
      }).recentViewsPerHour,
    ).toBe(100);
    expect(
      recommend(video, policy, now, {
        views: 11000,
        observedAt: "2026-12-05T12:00:00Z",
      }).recentViewsPerHour,
    ).toBeNull();
    expect(
      recommend(video, policy, now, {
        views: 9000,
        observedAt: now.toISOString(),
      }).recentViewsPerHour,
    ).toBeNull();
  });
  it("does not recommend prohibited topics or unrelated viral videos", () => {
    expect(
      recommend(
        {
          ...video,
          snippet: {
            ...video.snippet,
            title: "과장 광고",
            description: "생활용품",
          },
        },
        policy,
        now,
      ).score,
    ).toBe(0);
    expect(
      recommend(
        {
          ...video,
          snippet: {
            ...video.snippet,
            title: "football",
            description: "scores",
          },
        },
        policy,
        now,
      ).score,
    ).toBe(0);
  });
  it("uses official bounded CC search then stats, never downloads", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ items: [{ id: { videoId: video.id } }] }),
      )
      .mockResolvedValueOnce(Response.json(response));
    vi.stubGlobal("fetch", fetcher);
    expect(
      await searchYoutube(policy, true, { YOUTUBE_API_KEY: "test-only" }),
    ).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const url = fetcher.mock.calls[0][0] as URL;
    expect(url.hostname).toBe("www.googleapis.com");
    expect(url.searchParams.get("videoLicense")).toBe("creativeCommon");
    expect(url.searchParams.get("maxResults")).toBe("20");
  });
  it("blocks missing credentials and redacts provider errors", async () => {
    await expect(searchYoutube(policy, false, {})).rejects.toThrow(
      "YOUTUBE_API_KEY_MISSING",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("secret provider URL")),
    );
    await expect(
      searchYoutube(policy, false, { YOUTUBE_API_KEY: "test-only" }),
    ).rejects.toThrow("YOUTUBE_UNAVAILABLE");
  });
});
