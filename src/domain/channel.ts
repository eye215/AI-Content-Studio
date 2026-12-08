import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const topics = z.array(text(80)).max(30);
export const policySchema = z
  .object({
    concept: text(2000),
    audience: text(500),
    language: z.enum(["ko", "en", "ja"]),
    tone: text(300),
    topics,
    prohibitedTopics: topics,
    brand: z
      .object({
        color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
        font: z.enum(["system", "Noto Sans KR"]),
        template: z.enum([
          "product_discovery",
          "before_after",
          "explainer",
          "top_n",
        ]),
      })
      .strict(),
    cadence: z
      .object({
        timezone: z
          .string()
          .max(80)
          .refine((value) => {
            try {
              new Intl.DateTimeFormat("en", { timeZone: value });
              return true;
            } catch {
              return false;
            }
          }),
        weekdays: z
          .array(z.number().int().min(0).max(6))
          .min(1)
          .max(7)
          .refine((days) => new Set(days).size === days.length),
        times: z
          .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
          .min(1)
          .max(4)
          .refine((times) => new Set(times).size === times.length),
      })
      .strict(),
    monetization: z
      .object({
        mode: z.enum(["none", "affiliate", "sponsorship", "platform_ads"]),
        disclosure: z.string().trim().max(500),
      })
      .strict(),
    reviewMode: z.literal("manual"),
  })
  .strict();
export type ChannelPolicy = z.infer<typeof policySchema>;
export const createChannelSchema = z
  .object({ name: text(120), policy: policySchema })
  .strict();
export const updateChannelSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    name: text(120).optional(),
    status: z.enum(["draft", "active", "archived"]).optional(),
  })
  .strict()
  .refine((input) => input.name !== undefined || input.status !== undefined);
export const revisePolicySchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    policy: policySchema,
  })
  .strict();
export const channelIdSchema = z.uuid();
export const channelPresets: {
  id: string;
  name: string;
  label: string;
  policy: ChannelPolicy;
}[] = [
  {
    id: "discovery",
    name: "발견.zip",
    label: "생활용품 큐레이션",
    policy: {
      concept:
        "생활 속 불편을 줄이는 도구를 권리 확인된 실제 영상과 근거 있는 설명으로 소개합니다.",
      audience: "실용적인 생활용품을 찾는 한국어 사용자",
      language: "ko",
      tone: "간결하고 친근하게. 직접 사용하지 않은 제품을 사용한 것처럼 표현하지 않습니다.",
      topics: ["생활용품", "정리", "주방 도구"],
      prohibitedTopics: ["과장 광고", "근거 없는 효능", "무단 재사용"],
      brand: {
        color: "#14766c",
        font: "system",
        template: "product_discovery",
      },
      cadence: {
        timezone: "Asia/Seoul",
        weekdays: [1, 3, 5],
        times: ["19:00"],
      },
      monetization: {
        mode: "affiliate",
        disclosure:
          "제휴 링크가 포함된 경우 수수료 발생 사실을 명확히 표시합니다.",
      },
      reviewMode: "manual",
    },
  },
  {
    id: "learning",
    name: "알아두는 생활",
    label: "생활 정보 해설",
    policy: {
      concept:
        "일상에서 궁금한 원리를 검증한 출처와 허가된 실제 영상으로 쉽게 설명합니다.",
      audience: "짧고 정확한 생활 정보를 원하는 한국어 사용자",
      language: "ko",
      tone: "차분하고 명확하게. 사실과 추정을 구분합니다.",
      topics: ["생활 과학", "도구의 원리", "자원 절약"],
      prohibitedTopics: ["의료 진단", "허위 사실", "출처 없는 주장"],
      brand: { color: "#3451a0", font: "system", template: "explainer" },
      cadence: { timezone: "Asia/Seoul", weekdays: [2, 4], times: ["12:00"] },
      monetization: { mode: "none", disclosure: "" },
      reviewMode: "manual",
    },
  },
];
