import { z } from "zod";
import type { ChannelPolicy } from "../domain/channel";
import { StudioError } from "./errors";

const counter = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .refine(Number.isSafeInteger);
const videoSchema = z.object({
  id: z.string().regex(/^[\w-]{11}$/),
  snippet: z.object({
    title: z.string(),
    description: z.string(),
    publishedAt: z.iso.datetime(),
    channelTitle: z.string(),
  }),
  statistics: z.object({
    viewCount: counter.optional(),
    likeCount: counter.optional(),
    commentCount: counter.optional(),
  }),
  status: z
    .object({ license: z.enum(["youtube", "creativeCommon"]).optional() })
    .optional(),
});
export const videosSchema = z.object({ items: z.array(videoSchema) });
export type Video = z.infer<typeof videoSchema>;
export type Observation = { views: number | null; observedAt: string };
export function recommend(
  video: Video,
  policy: ChannelPolicy,
  now: Date,
  previous?: Observation,
) {
  const text = `${video.snippet.title} ${video.snippet.description}`
    .normalize("NFKC")
    .toLowerCase();
  const matched = policy.topics.filter((t) =>
    text.includes(t.normalize("NFKC").toLowerCase()),
  );
  const prohibited = policy.prohibitedTopics.filter((t) =>
    text.includes(t.normalize("NFKC").toLowerCase()),
  );
  const views = video.statistics.viewCount ?? null;
  const ageDays = Math.max(
    1,
    (now.getTime() - Date.parse(video.snippet.publishedAt)) / 86400000,
  );
  const averageDailyViews = views === null ? null : Math.round(views / ageDays);
  const hours = previous
    ? (now.getTime() - Date.parse(previous.observedAt)) / 3600000
    : 0;
  const recentViewsPerHour =
    previous &&
    previous.views !== null &&
    views !== null &&
    hours >= 1 &&
    hours <= 24 * 30 &&
    views >= previous.views
      ? Math.round((views - previous.views) / hours)
      : null;
  const likes = video.statistics.likeCount ?? null;
  const likeRate = views && likes !== null ? likes / views : null;
  const reasons = [
    `콘셉트 키워드 ${matched.length}개 일치`,
    recentViewsPerHour === null
      ? "최근 증가율은 후속 관측 필요"
      : `관측 간 시간당 ${recentViewsPerHour}회 증가`,
    "조회수는 수익 증거가 아님",
  ];
  const score =
    prohibited.length || !matched.length
      ? 0
      : Math.round(
          Math.min(40, matched.length * 15) +
            Math.min(
              35,
              Math.log10(1 + (recentViewsPerHour ?? averageDailyViews ?? 0)) *
                7,
            ) +
            Math.min(15, (likeRate ?? 0) * 300) +
            Math.max(0, 10 - ageDays / 3),
        );
  return {
    videoId: video.id,
    title: video.snippet.title,
    url: `https://www.youtube.com/watch?v=${video.id}`,
    author: video.snippet.channelTitle,
    publishedAt: video.snippet.publishedAt,
    observedAt: now.toISOString(),
    views,
    likes,
    comments: video.statistics.commentCount ?? null,
    averageDailyViews,
    recentViewsPerHour,
    likeRate,
    score,
    reasons,
    matchedTopics: matched,
    prohibitedMatches: prohibited,
    license: video.status?.license ?? "unknown",
    rightsStatus: "unverified",
    canReuse: false,
    estimatedRevenue: null,
    productionCost: null,
    monetization: policy.monetization.mode,
    approach:
      policy.monetization.mode === "affiliate"
        ? "동일 상품·제휴 조건 확인 후 원본 시연을 근거로 비교 설명"
        : "원본의 사실을 검증하고 새로운 관점·해설로 재구성",
    blockers: [
      "RIGHTS_REVIEW_REQUIRED",
      "ORIGINAL_SCRIPT_REQUIRED",
      "PRODUCTION_COST_UNVERIFIED",
    ],
  };
}
export async function searchYoutube(
  policy: ChannelPolicy,
  ccOnly: boolean,
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  if (!env.YOUTUBE_API_KEY) throw new StudioError("YOUTUBE_API_KEY_MISSING");
  if (!policy.topics.length) throw new StudioError("TOPICS_REQUIRED");
  const get = async (endpoint: string, params: Record<string, string>) => {
    const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
    for (const [k, v] of Object.entries({
      ...params,
      key: env.YOUTUBE_API_KEY as string,
    }))
      url.searchParams.set(k, v);
    try {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        redirect: "error",
        cache: "no-store",
      });
      if (!r.ok)
        throw new StudioError(
          r.status === 403
            ? "YOUTUBE_ACCESS_OR_QUOTA_BLOCKED"
            : "YOUTUBE_UNAVAILABLE",
        );
      return await r.json();
    } catch (e) {
      if (e instanceof StudioError) throw e;
      throw new StudioError("YOUTUBE_UNAVAILABLE");
    }
  };
  const search = z
    .object({
      items: z.array(
        z.object({
          id: z.object({ videoId: z.string().regex(/^[\w-]{11}$/) }),
        }),
      ),
    })
    .safeParse(
      await get("search", {
        part: "snippet",
        type: "video",
        q: policy.topics.slice(0, 3).join("|"),
        order: "viewCount",
        publishedAfter: new Date(Date.now() - 30 * 86400000).toISOString(),
        maxResults: "20",
        regionCode: "KR",
        relevanceLanguage: policy.language,
        safeSearch: "strict",
        ...(ccOnly ? { videoLicense: "creativeCommon" } : {}),
      }),
    );
  if (!search.success) throw new StudioError("YOUTUBE_RESPONSE_INVALID");
  const ids = [...new Set(search.data.items.map((v) => v.id.videoId))];
  if (!ids.length) return [];
  const response = videosSchema.safeParse(
    await get("videos", {
      part: "snippet,statistics,status",
      id: ids.join(","),
    }),
  );
  if (!response.success) throw new StudioError("YOUTUBE_RESPONSE_INVALID");
  return response.data.items.filter((v) => ids.includes(v.id));
}
