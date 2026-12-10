import { z } from "zod";
import type { SqlTransaction } from "../db/database";
import { StudioError } from "../errors";
import { gatewayChat } from "./runtime";
import type { Policy } from "./studio";

/*
 * Topic recommendation for the brand workspace.
 * Rank = AI score (0-100, from the free NVIDIA model through studio-media)
 *      + performance boost from real view metrics of published videos in the
 *        same category (0 until metrics exist)
 * Readiness rules (rights, privacy review, fact check) gate what can be made now.
 */

export const ANALYSIS_VERSION = "topic-score-v1";
const BATCH = 20;

type Evidence = Record<string, unknown>;
type Row = {
  id: string;
  topic: string;
  source_type: string;
  score: string | null;
  evidence_json: Evidence;
  status: string;
  content_id: string | null;
};

export type Readiness = {
  level: "ready" | "review" | "blocked";
  notes: string[];
};
export type CandidateView = {
  id: string;
  topic: string;
  category: string;
  level: string | null;
  aiScore: number | null;
  boost: number;
  rank: number | null;
  reason: string | null;
  hook: string | null;
  readiness: Readiness;
  contentId: string | null;
  /** Position in a serial (다해 episode order, Dogfoot curriculum order). */
  seq: number | null;
  /** Story arc the episode belongs to, e.g. "3화 · 동아리를 보고 대학을 골랐는데요". */
  arc: string | null;
};

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number.parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? n : null;
};
/** Serial position: archive candidate_no, or curriculum index (0-based → 1-based). */
export function seqOf(e: Evidence): number | null {
  const no = num(e.candidate_no);
  if (no !== null) return no;
  const idx = num(e.index);
  return idx === null ? null : idx + 1;
}
function arcOf(e: Evidence): string | null {
  const t = str(e.story_title);
  if (!t) return null;
  const no = num(e.story_no);
  return no === null ? t : `${no}화 · ${t}`;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
/** Archive rows store a placeholder topic; the episode title lives in evidence. */
const displayTopic = (topic: string, e: Evidence) => str(e.title) || topic;
const categoryOf = (e: Evidence) =>
  str(e.category_name) || str(e.category) || "기타";

export function readiness(sourceType: string, e: Evidence): Readiness {
  const notes: string[] = [];
  let level: Readiness["level"] = "ready";
  if (sourceType === "product_research") {
    if (str(e.rights_status) !== "verified") {
      level = "blocked";
      notes.push("영상 권리 미확인 (직접 촬영 또는 허가 필요)");
    }
    if (str(e.stock_status) !== "verified") notes.push("재고·가격 확인 필요");
  }
  if (e.requires_privacy_review === true || e.private_archive === true) {
    if (e.owner_consented === true) {
      notes.push("본인 경험담 · 타인·회사 실명 제외");
    } else {
      if (level === "ready") level = "review";
      notes.push("개인정보 검토 후 게시");
    }
  }
  if (str(e.fact_check_status) === "pending" || e.research_required === true)
    notes.push("대본 사실 확인 필요");
  if (str(e.content_type) === "timely_research_template")
    notes.push("최신 소식으로 주제 구체화 필요");
  return { level, notes };
}

/** Average views per category, relative to the brand average. */
async function performanceBoosts(tx: SqlTransaction, channelId: string) {
  const r = await tx.query<{ category: string; views: string; n: string }>(
    `WITH per_pub AS (
       SELECT p.id, max(m.metric_value) AS views,
              COALESCE(ca.evidence_json->>'category_name', ca.evidence_json->>'category', '기타') AS category
       FROM studio.publications p
       JOIN studio.metric_snapshots m ON m.publication_id = p.id AND m.metric_name IN ('views','video_views','plays')
       JOIN studio.renders r ON r.id = p.render_id
       JOIN studio.content_versions v ON v.id = r.version_id
       JOIN studio.contents c ON c.id = v.content_id
       JOIN studio.candidates ca ON ca.id = c.candidate_id
       WHERE c.channel_id = $1 AND p.status = 'published'
       GROUP BY p.id, category)
     SELECT category, avg(views)::text AS views, count(*)::text AS n FROM per_pub GROUP BY category`,
    [channelId],
  );
  const rows = r.rows.map((x) => ({
    category: x.category,
    views: Number(x.views),
    n: Number(x.n),
  }));
  const total = rows.reduce((a, x) => a + x.n, 0);
  const overall = total
    ? rows.reduce((a, x) => a + x.views * x.n, 0) / total
    : 0;
  const boosts = new Map<string, number>();
  for (const x of rows) {
    if (x.n < 2 || overall <= 0) continue;
    boosts.set(
      x.category,
      Math.max(-15, Math.min(15, Math.round((x.views / overall - 1) * 20))),
    );
  }
  return { boosts, published: total };
}

export async function listCandidates(tx: SqlTransaction, channelId: string) {
  const r = await tx.query<Row>(
    `SELECT ca.id, ca.topic, ca.source_type, ca.score::text AS score, ca.evidence_json, ca.status,
            (SELECT c.id FROM studio.contents c WHERE c.candidate_id = ca.id ORDER BY c.created_at DESC LIMIT 1) AS content_id
     FROM studio.candidates ca
     WHERE ca.channel_id = $1 AND ca.source_type <> 'youtube'
       AND ca.status <> 'used'`,
    [channelId],
  );
  const { boosts, published } = await performanceBoosts(tx, channelId);
  const items: CandidateView[] = r.rows.map((row) => {
    const e = row.evidence_json ?? {};
    const analysis = (e.analysis ?? {}) as Evidence;
    const aiScore = row.score === null ? null : Number(row.score);
    const category = categoryOf(e);
    const boost = boosts.get(category) ?? 0;
    return {
      id: row.id,
      topic: displayTopic(row.topic, e),
      category,
      level: str(e.level) || null,
      aiScore,
      boost,
      rank: aiScore === null ? null : Math.round(aiScore + boost),
      reason: str(analysis.reason) || null,
      hook: str(analysis.hook) || null,
      readiness: readiness(row.source_type, e),
      contentId: row.content_id,
      seq: seqOf(e),
      arc: arcOf(e),
    };
  });
  const order = { ready: 0, review: 1, blocked: 2 } as const;
  items.sort(
    (a, b) =>
      Number(Boolean(a.contentId)) - Number(Boolean(b.contentId)) ||
      order[a.readiness.level] - order[b.readiness.level] ||
      (b.rank ?? -1) - (a.rank ?? -1) ||
      a.topic.localeCompare(b.topic, "ko"),
  );
  return {
    items,
    total: items.length,
    analyzed: items.filter((x) => x.aiScore !== null).length,
    published,
  };
}

const resultSchema = z.object({
  items: z
    .array(
      z.object({
        n: z.coerce.number().int(),
        score: z.coerce.number().min(0).max(100),
        reason: z.string().max(200).default(""),
        hook: z.string().max(120).default(""),
      }),
    )
    .min(1),
});

function analysisPrompt(
  policy: Policy,
  batch: { n: number; topic: string; e: Evidence }[],
) {
  const system = `너는 한국 숏폼(유튜브 쇼츠·인스타 릴스) 기획 분석가다. 각 주제가 지금 게시했을 때 조회수를 얼마나 기대할 수 있는지 0~100점으로 평가한다.
평가 기준(가중치): 타깃 범위 30(비전문가도 멈춰서 볼까), 훅의 궁금증 25(첫 2초 질문/반전), 공감·실용성 20, 검색·시의성 15, 60초 AI 이미지+내레이션 영상으로 쉽게 설명 가능 10.
점수는 서로 비교되게 넓게 분포시켜라(대부분 50~70에 몰지 말 것). 실제 데이터가 아니라 예측임을 전제로 한다.
반드시 JSON만 출력: {"items":[{"n":번호,"score":정수,"reason":"한 줄 근거(30자 이내)","hook":"더 클릭될 제목 제안(25자 이내)"}]}`;
  const lines = batch.map((b) => {
    const extra = [
      str(b.e.category_name) || str(b.e.category),
      str(b.e.concept),
      b.e.level ? `레벨${str(b.e.level)}` : "",
    ]
      .filter(Boolean)
      .join(" / ");
    return `${b.n}. ${b.topic}${extra ? ` (${extra})` : ""}`;
  });
  const user = `브랜드: ${policy.name}
콘셉트: ${policy.concept}
타깃: ${policy.audience}
톤: ${policy.tone}

평가할 주제 ${batch.length}개:
${lines.join("\n")}`;
  return { system, user };
}

type Scored = { n: number; score: number; reason: string; hook: string };
/**
 * Free models occasionally emit slightly broken JSON (a missing colon in one
 * item). Parse strictly first, then salvage item by item so one bad entry does
 * not discard the whole batch.
 */
export function parseScores(raw: string): Scored[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = resultSchema.safeParse(
        JSON.parse(raw.slice(start, end + 1)),
      );
      if (parsed.success) return parsed.data.items;
    } catch {
      // fall through to salvage
    }
  }
  const items: Scored[] = [];
  for (const chunk of raw.split(/(?=\{\s*"n"\s*:)/)) {
    const n = /"n"\s*:\s*(\d+)/.exec(chunk);
    const score = /"score"\s*:\s*(\d+(?:\.\d+)?)/.exec(chunk);
    if (!n || !score) continue;
    const text = (key: string) =>
      new RegExp(`"${key}"?\\s*:?\\s*"([^"]*)"`).exec(chunk)?.[1] ?? "";
    const value = Number(score[1]);
    if (value < 0 || value > 100) continue;
    items.push({
      n: Number(n[1]),
      score: value,
      reason: text("reason"),
      hook: text("hook"),
    });
  }
  return items;
}

/** Picks the next unscored candidates (curriculum order first). */
export async function nextUnscored(tx: SqlTransaction, channelId: string) {
  const r = await tx.query<{
    id: string;
    topic: string;
    evidence_json: Evidence;
  }>(
    `SELECT id, topic, evidence_json FROM studio.candidates
     WHERE channel_id = $1 AND source_type <> 'youtube' AND score IS NULL
     ORDER BY (evidence_json->>'level') NULLS LAST, (evidence_json->>'index')::int NULLS LAST,
              (evidence_json->>'candidate_no')::int NULLS LAST, topic
     LIMIT ${BATCH}`,
    [channelId],
  );
  return r.rows;
}

export async function scoreBatch(
  policy: Policy,
  rows: { id: string; topic: string; evidence_json: Evidence }[],
) {
  const batch = rows.map((row, i) => ({
    n: i + 1,
    topic: displayTopic(row.topic, row.evidence_json ?? {}),
    e: row.evidence_json ?? {},
  }));
  const prompt = analysisPrompt(policy, batch);
  for (const model of [
    "nvidia/nemotron-3.5-lightning-30b-a3b",
    "z-ai/glm-5.3-flash",
  ]) {
    try {
      const out = await gatewayChat({
        model,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
        maxTokens: 3000,
        temperature: 0.3,
      });
      const scored = parseScores(out.content)
        .filter((x) => x.n >= 1 && x.n <= rows.length)
        .map((x) => ({
          id: rows[x.n - 1].id,
          score: Math.round(x.score),
          reason: x.reason.slice(0, 80),
          hook: x.hook.slice(0, 40),
        }));
      if (scored.length) return { scored, model: out.model };
    } catch (error) {
      if (error instanceof StudioError && !error.retryable) throw error;
    }
  }
  throw new StudioError("ANALYSIS_FAILED", true);
}

export async function saveScores(
  tx: SqlTransaction,
  channelId: string,
  result: Awaited<ReturnType<typeof scoreBatch>>,
) {
  for (const s of result.scored) {
    await tx.query(
      `UPDATE studio.candidates
       SET score = $3,
           evidence_json = evidence_json || jsonb_build_object('analysis',
             jsonb_build_object('reason', $4::text, 'hook', $5::text, 'model', $6::text,
                                'version', $7::text, 'scored_at', now()))
       WHERE id = $1 AND channel_id = $2`,
      [
        s.id,
        channelId,
        s.score,
        s.reason,
        s.hook,
        result.model,
        ANALYSIS_VERSION,
      ],
    );
  }
}

/** Clears AI scores so the brand can be re-analyzed (keeps every other field). */
export async function resetScores(tx: SqlTransaction, channelId: string) {
  await tx.query(
    `UPDATE studio.candidates SET score = NULL, evidence_json = evidence_json - 'analysis'
     WHERE channel_id = $1 AND source_type <> 'youtube' AND score IS NOT NULL`,
    [channelId],
  );
}

export async function candidateForContent(
  tx: SqlTransaction,
  channelId: string,
  candidateId: string,
) {
  const r = await tx.query<{
    topic: string;
    source_type: string;
    evidence_json: Evidence;
  }>(
    "SELECT topic, source_type, evidence_json FROM studio.candidates WHERE id = $1 AND channel_id = $2",
    [candidateId, channelId],
  );
  const row = r.rows[0];
  if (!row) throw new StudioError("NOT_FOUND");
  if (readiness(row.source_type, row.evidence_json ?? {}).level === "blocked")
    throw new StudioError("CANDIDATE_BLOCKED");
  return displayTopic(row.topic, row.evidence_json ?? {});
}

export type StoryContext = { concept: string; story: string; category: string };
/** Source material the script must be based on (e.g. the owner's real experience). */
export async function candidateContext(
  tx: SqlTransaction,
  contentId: string,
): Promise<StoryContext | null> {
  const r = await tx.query<{ evidence_json: Evidence }>(
    `SELECT ca.evidence_json FROM studio.contents c
     JOIN studio.candidates ca ON ca.id = c.candidate_id WHERE c.id = $1`,
    [contentId],
  );
  const e = r.rows[0]?.evidence_json;
  if (!e) return null;
  const story = [str(e.story_title), str(e.story_details)]
    .filter(Boolean)
    .join(" — ");
  const concept = [str(e.concept), str(e.learning_objective)]
    .filter(Boolean)
    .join(" / ");
  if (!story && !concept) return null;
  return { concept, story, category: categoryOf(e) };
}
