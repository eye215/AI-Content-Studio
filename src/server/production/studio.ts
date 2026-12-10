import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { SqlTransaction } from "../db/database";
import { StudioError } from "../errors";

/**
 * Web production pipeline, driven by each brand's active policy:
 * topic → script (NVIDIA) → scene images (Workers AI) → narration (Gemini TTS)
 * → render (GitHub Actions FFmpeg) → review/approve. Every change appends an
 * immutable content_versions row, so earlier versions stay viewable.
 */
export const TEMPLATE_VERSION = "studio-web-v1";
const sceneSchema = z.object({
  // Empty for instatoon episodes (speech bubbles + BGM, no voice-over).
  narration: z.string().trim().max(600).default(""),
  // Explainer: on-screen headline. Instatoon: the speech-bubble line.
  caption: z.string().trim().min(1).max(80),
  visual: z.string().trim().min(1).max(1200),
  // Instatoon panel badge: time ("PM 07:00") or when/where ("초등학교 4학년").
  badge: z.string().trim().max(24).default(""),
});
export const scriptSchema = z.object({
  topic: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(120),
  hookKeyword: z.string().trim().max(40).default(""),
  /** Series episode number (instatoon), shown as the "EP.04" badge. */
  episode: z.number().int().min(1).max(9999).optional(),
  scenes: z.array(sceneSchema).min(2).max(10),
  post: z
    .object({
      caption: z.string().trim().max(2200).default(""),
      hashtags: z.array(z.string().trim().max(60)).max(30).default([]),
    })
    .default({ caption: "", hashtags: [] }),
  quiz: z
    .array(
      z.object({
        q: z.string().trim().min(1).max(300),
        choices: z.array(z.string().trim().min(1).max(200)).min(2).max(5),
        answer: z.number().int().min(1).max(5),
        explain: z.string().trim().max(600).default(""),
      }),
    )
    .max(5)
    .default([]),
  sources: z.array(z.string().trim().max(500)).max(10).default([]),
});
export type Script = z.infer<typeof scriptSchema>;
export type Timeline = {
  images: Record<string, string>; // scene index (1-based) → media asset id
  voice?: { assetId: string; durationMs: number; voice: string };
};
/** Speech-bubble episodes (instatoon) render with background music, no narration. */
export const isBubbleScript = (script: Script) =>
  script.scenes.every((s) => !s.narration);

/** Next series episode number for the brand (registered + produced episodes). */
export async function nextEpisode(
  tx: SqlTransaction,
  channelId: string,
  contentId: string,
) {
  const own = await tx.query<{ ep: string | null }>(
    `SELECT (v.script_json->>'episode') AS ep FROM studio.content_versions v
     WHERE v.content_id = $1 AND v.script_json ? 'episode'
     ORDER BY v.version DESC LIMIT 1`,
    [contentId],
  );
  if (own.rows[0]?.ep) return Number(own.rows[0].ep);
  const r = await tx.query<{ max: string | null }>(
    `SELECT max((v.script_json->>'episode')::int)::text AS max
     FROM studio.content_versions v JOIN studio.contents c ON c.id = v.content_id
     WHERE c.channel_id = $1 AND c.id <> $2 AND v.script_json ? 'episode'`,
    [channelId, contentId],
  );
  return Number(r.rows[0]?.max ?? 0) + 1;
}

/** Background music for a brand (owner-uploaded tracks), rotated by episode. */
export async function brandMusic(
  tx: SqlTransaction,
  channelId: string,
  episode: number,
) {
  const r = await tx.query<{ id: string }>(
    `SELECT id FROM studio.media_assets
     WHERE provenance_json->>'kind' = 'bgm' AND provenance_json->>'channel_id' = $1
     ORDER BY created_at, id`,
    [channelId],
  );
  if (!r.rows.length) return null;
  return r.rows[(Math.max(1, episode) - 1) % r.rows.length].id;
}
export type ContentSummary = {
  id: string;
  title: string;
  state: string;
  createdAt: string;
  versions: number;
};

export type Policy = {
  channelId: string;
  name: string;
  policyId: string;
  concept: string;
  audience: string;
  tone: string;
  language: string;
  brand: Record<string, unknown>;
};
export async function brandPolicy(
  tx: SqlTransaction,
  channelId: string,
): Promise<Policy> {
  const r = await tx.query<{
    id: string;
    name: string;
    policy_id: string;
    concept: string;
    audience: string;
    tone: string;
    language: string;
    brand_json: Record<string, unknown>;
  }>(
    `SELECT c.id, c.name, p.id AS policy_id, p.concept, p.audience, p.tone, p.language, p.brand_json
     FROM studio.channels c JOIN studio.channel_policies p ON p.id = c.active_policy_id
     WHERE c.id = $1 AND c.status <> 'archived'`,
    [channelId],
  );
  const row = r.rows[0];
  if (!row) throw new StudioError("NOT_FOUND");
  return {
    channelId: row.id,
    name: row.name,
    policyId: row.policy_id,
    concept: row.concept,
    audience: row.audience,
    tone: row.tone,
    language: row.language,
    brand: row.brand_json ?? {},
  };
}
const production = (p: Policy) =>
  (p.brand.production_policy ?? {}) as Record<string, unknown>;

export async function listContents(tx: SqlTransaction, channelId: string) {
  const r = await tx.query<{
    id: string;
    title: string;
    state: string;
    created_at: Date;
    versions: string;
  }>(
    `SELECT c.id, c.title, c.state, c.created_at, count(v.id) AS versions
     FROM studio.contents c LEFT JOIN studio.content_versions v ON v.content_id = c.id
     WHERE c.channel_id = $1 GROUP BY c.id ORDER BY c.created_at DESC LIMIT 100`,
    [channelId],
  );
  return r.rows.map<ContentSummary>((row) => ({
    id: row.id,
    title: row.title,
    state: row.state,
    createdAt: new Date(row.created_at).toISOString(),
    versions: Number(row.versions),
  }));
}

export async function createContent(
  tx: SqlTransaction,
  workspaceId: string,
  channelId: string,
  topic: string,
  candidateId: string | null = null,
) {
  const policy = await brandPolicy(tx, channelId);
  const fingerprint = createHash("sha256")
    .update(`${channelId}:${topic}:${randomUUID()}`)
    .digest("hex");
  const r = await tx.query<{ id: string }>(
    `INSERT INTO studio.contents(workspace_id, channel_id, title, state, policy_id, fingerprint, candidate_id)
     VALUES ($1,$2,$3,'draft',$4,$5,$6) RETURNING id`,
    [workspaceId, channelId, topic, policy.policyId, fingerprint, candidateId],
  );
  return r.rows[0].id;
}

type VersionRow = {
  id: string;
  version: number;
  script_json: Record<string, unknown>;
  timeline_json: Record<string, unknown>;
  model_versions_json: Record<string, unknown>;
  created_at: Date;
};
export async function loadContent(tx: SqlTransaction, contentId: string) {
  const c = await tx.query<{
    id: string;
    channel_id: string;
    title: string;
    state: string;
    created_at: Date;
  }>(
    "SELECT id, channel_id, title, state, created_at FROM studio.contents WHERE id = $1",
    [contentId],
  );
  const content = c.rows[0];
  if (!content) throw new StudioError("NOT_FOUND");
  const v = await tx.query<VersionRow>(
    `SELECT id, version, script_json, timeline_json, model_versions_json, created_at
     FROM studio.content_versions WHERE content_id = $1 ORDER BY version DESC LIMIT 30`,
    [contentId],
  );
  const latest = v.rows[0];
  const script = latest ? scriptSchema.safeParse(latest.script_json) : null;
  const timeline = (latest?.timeline_json ?? { images: {} }) as Timeline;
  const renders = latest
    ? (
        await tx.query<{
          id: string;
          version_id: string;
          status: string;
          duration_ms: string | null;
          created_at: Date;
          qc_json: Record<string, unknown>;
        }>(
          `SELECT r.id, r.version_id, r.status, r.duration_ms, r.created_at, r.qc_json
           FROM studio.renders r JOIN studio.content_versions v ON v.id = r.version_id
           WHERE v.content_id = $1 ORDER BY r.created_at DESC LIMIT 10`,
          [contentId],
        )
      ).rows
    : [];
  return {
    content: {
      id: content.id,
      channelId: content.channel_id,
      title: content.title,
      state: content.state,
      createdAt: new Date(content.created_at).toISOString(),
    },
    latest: latest
      ? {
          id: latest.id,
          version: latest.version,
          script: script?.success ? script.data : null,
          timeline: { images: timeline.images ?? {}, voice: timeline.voice },
          models: latest.model_versions_json,
          createdAt: new Date(latest.created_at).toISOString(),
        }
      : null,
    versions: v.rows.map((row) => ({
      id: row.id,
      version: row.version,
      models: row.model_versions_json,
      createdAt: new Date(row.created_at).toISOString(),
    })),
    renders: renders.map((r) => ({
      id: r.id,
      versionId: r.version_id,
      status: r.status,
      durationMs: r.duration_ms ? Number(r.duration_ms) : null,
      createdAt: new Date(r.created_at).toISOString(),
      error: typeof r.qc_json?.error === "string" ? r.qc_json.error : null,
    })),
  };
}
export type ContentDetail = Awaited<ReturnType<typeof loadContent>>;

/** Append a version; unchanged parts are carried forward from the latest one. */
export async function appendVersion(
  tx: SqlTransaction,
  workspaceId: string,
  contentId: string,
  change: {
    script?: Script;
    timeline?: Timeline;
    models?: Record<string, unknown>;
    state?: string;
  },
) {
  // Serialize writers on the parent row: content_versions is append-only for
  // the runtime role (no UPDATE grant), so it cannot be row-locked itself.
  const locked = await tx.query(
    "SELECT id FROM studio.contents WHERE id = $1 FOR UPDATE",
    [contentId],
  );
  if (!locked.rows.length) throw new StudioError("NOT_FOUND");
  const prev = await tx.query<VersionRow>(
    `SELECT id, version, script_json, timeline_json, model_versions_json, created_at
     FROM studio.content_versions WHERE content_id = $1 ORDER BY version DESC LIMIT 1`,
    [contentId],
  );
  const last = prev.rows[0];
  const script = change.script ?? last?.script_json;
  if (!script) throw new StudioError("SCRIPT_REQUIRED");
  const r = await tx.query<{ id: string }>(
    `INSERT INTO studio.content_versions(workspace_id, content_id, version, script_json, timeline_json, template_version, model_versions_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [
      workspaceId,
      contentId,
      (last?.version ?? 0) + 1,
      JSON.stringify(script),
      JSON.stringify(change.timeline ?? last?.timeline_json ?? { images: {} }),
      TEMPLATE_VERSION,
      JSON.stringify({
        ...(last?.model_versions_json ?? {}),
        ...change.models,
      }),
    ],
  );
  const title = change.script?.title;
  await tx.query(
    "UPDATE studio.contents SET state = COALESCE($2, state), title = COALESCE($3, title) WHERE id = $1",
    [contentId, change.state ?? null, title ?? null],
  );
  return r.rows[0].id;
}

/* ----------------------------- Script step ----------------------------- */

export function scriptPrompt(
  policy: Policy,
  topic: string,
  context?: { concept: string; story: string; category: string } | null,
) {
  const p = production(policy);
  const spec = (p.output_spec ?? {}) as { duration_sec?: number[] };
  const [minS, maxS] = spec.duration_sec ?? [30, 60];
  const structure = Array.isArray(p.structure) ? p.structure.join(" → ") : "";
  const explainer = policy.brand.template === "explainer" && !isToon(policy);
  const system = [
    `너는 SNS 브랜드 '${policy.name}'의 숏폼 작가다.`,
    `콘셉트: ${policy.concept}`,
    `타깃: ${policy.audience}`,
    `톤: ${policy.tone}. 언어: ${policy.language || "ko"}.`,
    structure && `장면 구성 순서: ${structure}.`,
    typeof p.narration_style === "string" &&
      `내레이션 스타일: ${p.narration_style}.`,
    typeof p.negative_prompt === "string" && `금지: ${p.negative_prompt}.`,
    "기술적·사실적으로 정확해야 한다. 과장, 허위, 확인되지 않은 수치 금지. 실제 사람 이름·회사·개인정보 금지.",
    context?.story &&
      "아래 '실제 경험'은 화자 본인의 이야기이며 공개에 동의했다. 이 경험을 사실대로 바탕으로 쓰고, 없는 사건·대사·결과를 지어내지 않는다. 화자 외 다른 사람의 실명, 학교·회사·고객사 이름은 쓰지 않는다.",
    ...(isToon(policy)
      ? [
          "형식: 8컷 인스타툰 릴스(컷당 약 4~5초, 내레이션 없음, 배경음악). 화자 '나'(다해)의 1인칭 독백·대사가 말풍선으로 나온다.",
          "컷은 정확히 8개. 기승전결: 1컷 상황/훅 → 중간 전개·반전 → 마지막 2컷 감정의 결론(공감 가는 한 줄).",
          "각 컷 caption은 말풍선 대사: 구어체 1~2문장, 40자 이내, 감탄·말줄임(…)·느낌표 자연스럽게. narration은 빈 문자열.",
          "각 컷 badge는 그 컷의 시간(예: 'PM 07:00', 'AM 02:00') 또는 시기·장소(예: '초등학교 4학년'). 12자 이내, 이야기 흐름에 맞게. 모르면 빈 문자열.",
          "hookKeyword는 말풍선에서 노란 형광펜으로 강조할 핵심 단어 하나(대사 안에 그대로 있는 단어).",
          "title은 마지막 컷의 결론 문장처럼 짧게.",
          "visual은 영어 이미지 프롬프트(그림 안에 글자·말풍선 없음).",
        ]
      : [
          `세로 영상 ${minS}~${maxS}초 분량. 한국어 내레이션 전체 합계 ${Math.round(minS * 5.5)}~${Math.round(maxS * 5)}자.`,
          "장면 5~7개. 각 장면 narration은 1~3문장, caption은 화면 상단 핵심 문구(20자 이내), visual은 영어 이미지 프롬프트(화면에 글자·숫자·로고 없음).",
        ]),
    "JSON 하나만 출력한다. 마크다운·설명 금지. 형식:",
    isToon(policy)
      ? `{"title":"...","hookKeyword":"...","scenes":[{"badge":"PM 07:00","caption":"말풍선 대사","narration":"","visual":"..."}],"post":{"caption":"게시글 본문","hashtags":["#..."]}}`
      : `{"title":"...","hookKeyword":"첫 장면에서 노란색으로 강조할 핵심어","scenes":[{"narration":"...","caption":"...","visual":"..."}],"post":{"caption":"게시글 본문","hashtags":["#..."]}${explainer ? ',"quiz":[{"q":"...","choices":["...","...","...","..."],"answer":1,"explain":"..."}],"sources":["공식 문서 URL"]' : ""}}`,
    explainer && !isToon(policy)
      ? "quiz는 정확히 3문제, sources는 공식 문서 URL만."
      : "",
    isToon(policy) &&
      "이 브랜드는 손그림 인스타툰이다. visual은 영어로, 주인공(the main character) 한 명의 행동·장소·표정·소품만 묘사한다. 머리색·눈·체형은 쓰지 않는다(고정 설정이 자동으로 붙는다). 의상은 장면에 맞게 영어로 쓴다: 회사는 'beige collared shirt, ID badge lanyard, laptop bag', 노래·연기·안무 연습은 'hair tied in a high ponytail, black vest over white t-shirt, water bottle', 무대 공연은 'lavender puff-sleeve dress', 일상은 'casual outfit with a coffee cup'. 연습 장면에서는 머리를 반드시 높은 포니테일로 묶는다. 포스터·간판·문서·화면처럼 글자가 생기는 소품은 피하고, 꼭 필요하면 'blank'로 쓴다. 실존 인물·다른 사람 얼굴은 그리지 않는다.",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    system,
    user: [
      `주제: ${topic}`,
      context?.category && `분류: ${context.category}`,
      context?.concept && `핵심: ${context.concept}`,
      context?.story && `실제 경험: ${context.story}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
/** Extract the first JSON object from a model reply and validate it. */
export function parseScript(raw: string, topic: string): Script {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new StudioError("SCRIPT_INVALID", true);
  let data: unknown;
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw new StudioError("SCRIPT_INVALID", true);
  }
  const parsed = scriptSchema.safeParse({
    ...(data as Record<string, unknown>),
    topic,
  });
  if (!parsed.success) throw new StudioError("SCRIPT_INVALID", true);
  return parsed.data;
}

/* ----------------------------- Media assets ---------------------------- */

export async function registerAsset(
  tx: SqlTransaction,
  workspaceId: string,
  asset: {
    key: string;
    sha256: string;
    mime: string;
    width?: number;
    height?: number;
    durationMs?: number;
    provenance: Record<string, unknown>;
  },
) {
  const r = await tx.query<{ id: string }>(
    `INSERT INTO studio.media_assets(workspace_id, object_key, sha256, mime, width, height, duration_ms, provenance_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (workspace_id, sha256) DO UPDATE SET sha256 = EXCLUDED.sha256
     RETURNING id`,
    [
      workspaceId,
      asset.key,
      asset.sha256,
      asset.mime,
      asset.width ?? null,
      asset.height ?? null,
      asset.durationMs ?? null,
      JSON.stringify(asset.provenance),
    ],
  );
  return r.rows[0].id;
}
export async function getAsset(tx: SqlTransaction, id: string) {
  const r = await tx.query<{ object_key: string; mime: string }>(
    "SELECT object_key, mime FROM studio.media_assets WHERE id = $1",
    [id],
  );
  if (!r.rows[0]) throw new StudioError("NOT_FOUND");
  return { key: r.rows[0].object_key, mime: r.rows[0].mime };
}
/** The brand's newest character board, used as the drawing reference. */
export async function characterReference(
  tx: SqlTransaction,
  channelId: string,
) {
  const r = await tx.query<{ object_key: string; mime: string }>(
    `SELECT object_key, mime FROM studio.media_assets
     WHERE provenance_json->>'kind' = 'character_reference' AND provenance_json->>'channelId' = $1
     ORDER BY created_at DESC LIMIT 1`,
    [channelId],
  );
  const row = r.rows[0];
  return row ? { key: row.object_key, mime: row.mime } : null;
}
/** Free-tier guard: generated assets per kind since UTC midnight. */
export async function generatedToday(tx: SqlTransaction, kind: string) {
  const r = await tx.query<{ n: string }>(
    `SELECT count(*) AS n FROM studio.media_assets
     WHERE provenance_json->>'kind' = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    [kind],
  );
  return Number(r.rows[0]?.n ?? 0);
}
// Workers AI free allocation: 10,000 neurons over a rolling 24 hours (measured:
// usage from the previous afternoon still blocked calls after UTC midnight).
// Measured cost per 1024x1024 image: FLUX.1 schnell (8 steps) ~326 neurons,
// FLUX.2 klein 4B with a reference image ~110 neurons.
export const DAILY_LIMITS = { image: 28, voice: 12 } as const;
export const NEURON_BUDGET = 9_500; // keep headroom under the 10,000 cap
export const imageNeurons = (model: string) =>
  /klein-4b/.test(model) ? 110 : 326;

/** Neurons spent on images in the last 24 hours (rolling, like the free cap). */
export async function imageNeuronsUsed(tx: SqlTransaction) {
  const r = await tx.query<{ model: string | null; n: string }>(
    `SELECT provenance_json->>'model' AS model, count(*) AS n FROM studio.media_assets
     WHERE provenance_json->>'kind' = 'image' AND created_at >= now() - interval '24 hours'
     GROUP BY 1`,
  );
  return r.rows.reduce(
    (a, x) => a + imageNeurons(x.model ?? "") * Number(x.n),
    0,
  );
}

/** Hand-drawn toon brands (e.g. 다해) must not get the photoreal diorama look. */
export function isToon(policy: Policy) {
  const style = production(policy).visual_style;
  return (
    typeof style === "string" && /인스타툰|웹툰|손그림|toon|comic/i.test(style)
  );
}
// Fixed look of the series character, repeated in every scene prompt so a
// text-only model stays as close as possible to the character board.
// Tuned against the 다해 character board v1.0 by side-by-side comparison
// (emoticon doodle style keeps the board's simple dot eyes and round chibi body).
const TOON_STYLE =
  "Simple cute doodle-style illustration, Korean KakaoTalk emoticon character style";
const TOON_HAIR_DOWN =
  "Hair: very long dark chocolate brown hair (#6B4A3B, not orange, not blonde, not caramel) with big loose soft waves, thick and voluminous, getting wider and fuller toward the ends, reaching past her hips, soft side-swept bangs, hair worn down, smooth not frizzy.";
const TOON_HAIR_TIED =
  "Hair: dark chocolate brown hair (#6B4A3B) all gathered into one high ponytail tied with a hair tie, no loose hair falling on the shoulders or back, soft side-swept bangs.";
const TOON_CHARACTER = `Main character: cute plump chibi young Korean woman, 2.5 heads tall, big round face, short stubby limbs, rounded chubby body. ${TOON_HAIR_DOWN} Face: two plain solid black vertical oval eyes, no eyelashes, round peach blush circles, tiny smiling mouth. Default outfit unless the scene says otherwise: loose pale cream beige hoodie (#FFE8C8) with the hood down and two drawstrings, dark charcoal gray pants, white sneakers`;
/** Prompt for the reference-image model: the board supplies the look, text only the scene. */
export function referencePrompt(visual: string) {
  const hair = /ponytail|tied up|hair tied|\bbun\b/i.test(visual)
    ? "Her hair is all gathered into one high ponytail like the ponytail view in the reference, no loose hair on the back."
    : "Her hair is worn down, long and wavy exactly like the reference.";
  return `Draw the same character as in the reference sheet: identical face (simple black oval dot eyes, peach blush, small mouth), identical long brown wavy hair, identical chubby 2.5-head chibi proportions, identical hand-drawn instatoon line art, coloring and palette. ${hair} New single illustration, one character only. Scene: ${visual}. Simple warm background matching the scene. No text, no letters, no speech bubbles, no brand logos, do not copy the reference layout.`;
}
export function imagePrompt(policy: Policy, visual: string) {
  const p = production(policy);
  if (isToon(policy)) {
    let character =
      typeof p.character_prompt_en === "string"
        ? p.character_prompt_en
        : TOON_CHARACTER;
    // Practice scenes: the board requires all hair tied, no loose hair.
    if (/ponytail|tied up|hair tied|\bbun\b/i.test(visual))
      character = character.replace(TOON_HAIR_DOWN, TOON_HAIR_TIED);
    return `${TOON_STYLE}: ${character}. Scene: ${visual}. Single panel, simple background matching the scene, blank posters and signs. Clean warm brown outlines, flat soft pastel colors, minimal shading. No text, no letters, no numbers, no brand logos, no speech bubbles, not anime, not photorealistic, not 3D`;
  }
  const style =
    typeof p.visual_style === "string" && /[a-z]/i.test(p.visual_style)
      ? p.visual_style
      : "cinematic photorealistic";
  return `${style}, tilt-shift macro photography. ${visual}. Cinematic volumetric lighting, shallow depth of field, highly detailed, vertical composition, no text, no letters, no numbers, no logos`;
}

/* ------------------------------ Rendering ------------------------------ */

export async function queueRender(
  tx: SqlTransaction,
  workspaceId: string,
  contentId: string,
) {
  const detail = await loadContent(tx, contentId);
  const latest = detail.latest;
  if (!latest?.script) throw new StudioError("SCRIPT_REQUIRED");
  const missing = latest.script.scenes.some(
    (_, i) => !latest.timeline.images[String(i + 1)],
  );
  if (missing) throw new StudioError("SCENE_IMAGES_REQUIRED");
  if (isBubbleScript(latest.script)) {
    const music = await brandMusic(
      tx,
      detail.content.channelId,
      latest.script.episode ?? 1,
    );
    if (!music) throw new StudioError("MUSIC_REQUIRED");
  } else if (!latest.timeline.voice) throw new StudioError("VOICE_REQUIRED");
  if (
    detail.renders.some(
      (r) =>
        r.versionId === latest.id && ["queued", "running"].includes(r.status),
    )
  )
    throw new StudioError("RENDER_EXISTS_OR_IN_PROGRESS");
  const render = await tx.query<{ id: string }>(
    `INSERT INTO studio.renders(workspace_id, version_id, status, codec_json)
     VALUES ($1,$2,'queued',$3) RETURNING id`,
    [
      workspaceId,
      latest.id,
      JSON.stringify({ width: 1080, height: 1920, format: "mp4" }),
    ],
  );
  const renderId = render.rows[0].id;
  await tx.query(
    `INSERT INTO studio.jobs(workspace_id, channel_id, type, payload_json, idempotency_key, status)
     VALUES ($1,$2,'render',$3,$4,'queued')`,
    [
      workspaceId,
      detail.content.channelId,
      JSON.stringify({ renderId, versionId: latest.id, contentId }),
      `render:${renderId}`,
    ],
  );
  await tx.query(
    "UPDATE studio.contents SET state = 'rendering' WHERE id = $1",
    [contentId],
  );
  return renderId;
}

export function uuidParam(value: string) {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new StudioError("INVALID_REQUEST");
  return parsed.data;
}
