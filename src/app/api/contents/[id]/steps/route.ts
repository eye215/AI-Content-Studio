import { z } from "zod";
import { authenticated } from "../../../../../server/auth/request";
import {
  requireOrigin,
  requireWrite,
} from "../../../../../server/auth/session";
import { StudioError } from "../../../../../server/errors";
import { apiError, json, requestJson } from "../../../../../server/http";
import { candidateContext } from "../../../../../server/production/candidates";
import {
  gatewayChat,
  gatewaySpeech,
  generateWithReference,
  mediaBucket,
  readObject,
  sha256Hex,
  wavDurationMs,
  workersAI,
} from "../../../../../server/production/runtime";
import {
  appendVersion,
  brandPolicy,
  characterReference,
  DAILY_LIMITS,
  generatedToday,
  imageNeurons,
  imageNeuronsUsed,
  imagePrompt,
  isToon,
  loadContent,
  NEURON_BUDGET,
  nextEpisode,
  parseScript,
  queueRender,
  referencePrompt,
  registerAsset,
  type Script,
  scriptPrompt,
  scriptSchema,
  type Timeline,
  uuidParam,
} from "../../../../../server/production/studio";

// One AI call per request keeps each Worker invocation short; the client
// sequences scenes. DB work is split around the model call so no transaction
// stays open while a model runs.
type Context = { params: Promise<{ id: string }> };
const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const REFERENCE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const VOICE = "Charon";
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("script") }).strict(),
  z
    .object({
      action: z.literal("edit"),
      title: z.string().trim().min(1).max(120),
      scenes: z
        .array(
          z.object({
            narration: z.string().trim().max(600).default(""),
            caption: z.string().trim().min(1).max(80),
            visual: z.string().trim().min(1).max(1200),
            badge: z.string().trim().max(24).default(""),
          }),
        )
        .min(2)
        .max(10),
    })
    .strict(),
  z
    .object({
      action: z.literal("image"),
      scene: z.number().int().min(1).max(10),
      // Free-text correction ("머리를 묶어줘") applied to this scene's prompt.
      instruction: z.string().trim().min(2).max(300).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("revise"),
      instruction: z.string().trim().min(2).max(500),
    })
    .strict(),
  z.object({ action: z.literal("voice") }).strict(),
  z.object({ action: z.literal("render") }).strict(),
  z.object({ action: z.literal("approve") }).strict(),
]);

/**
 * True when a "revision" is practically the old script (a word or two
 * swapped): character-bigram overlap of narration + captions ≥ 97%.
 */
function sameScenes(a: Script, b: Script) {
  const grams = (x: Script) => {
    const t = x.scenes
      .map((s) => s.narration + s.caption)
      .join("")
      .replace(/\s+/g, "");
    const g = new Set<string>();
    for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2));
    return g;
  };
  const ga = grams(a);
  const gb = grams(b);
  let common = 0;
  for (const x of ga) if (gb.has(x)) common++;
  return common / Math.max(1, ga.size + gb.size - common) >= 0.97;
}

export async function POST(request: Request, { params }: Context) {
  try {
    requireOrigin(request);
    const contentId = uuidParam((await params).id);
    const input = await requestJson(request, schema, 32_000);
    const prepared = await authenticated(async (tx, identity) => {
      requireWrite(identity);
      const detail = await loadContent(tx, contentId);
      const policy = await brandPolicy(tx, detail.content.channelId);
      const limits = {
        image: await imageNeuronsUsed(tx),
        voice: await generatedToday(tx, "voice"),
      };
      const context =
        input.action === "script" || input.action === "revise"
          ? await candidateContext(tx, contentId)
          : null;
      const reference =
        input.action === "image" && isToon(policy)
          ? await characterReference(tx, detail.content.channelId)
          : null;
      const episode =
        input.action === "script" && isToon(policy)
          ? await nextEpisode(tx, detail.content.channelId, contentId)
          : undefined;
      return { identity, detail, policy, limits, context, reference, episode };
    });
    const { identity, detail, policy } = prepared;
    const ws = identity.workspaceId;
    const latest = detail.latest;

    if (input.action === "script") {
      const topic = latest?.script?.topic ?? detail.content.title;
      const prompt = scriptPrompt(policy, topic, prepared.context);
      let script: Script | undefined;
      let meta: Awaited<ReturnType<typeof gatewayChat>> | undefined;
      for (const model of [
        "nvidia/nemotron-3.5-lightning-30b-a3b",
        "z-ai/glm-5.3-flash",
      ]) {
        try {
          meta = await gatewayChat({
            model,
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.user },
            ],
          });
          script = parseScript(meta.content, topic);
          break;
        } catch (error) {
          if (!(error instanceof StudioError) || !error.retryable) throw error;
        }
      }
      if (!script || !meta) throw new StudioError("SCRIPT_INVALID", true);
      const result: Script = { ...script, episode: prepared.episode };
      const info = meta;
      await authenticated((tx) =>
        appendVersion(tx, ws, contentId, {
          script: result,
          timeline: { images: {} },
          models: {
            script: { model: info.model, ms: info.ms, usage: info.usage },
            images: {},
            voice: null,
          },
          state: "scripting",
        }),
      );
    } else if (input.action === "edit") {
      if (!latest?.script) throw new StudioError("SCRIPT_REQUIRED");
      const next = scriptSchema.parse({
        ...latest.script,
        title: input.title,
        scenes: input.scenes,
      });
      await authenticated((tx) =>
        appendVersion(tx, ws, contentId, {
          script: next,
          timeline: carryOver(latest.script!, next, latest.timeline),
          models: { edited: new Date().toISOString() },
        }),
      );
    } else if (input.action === "revise") {
      if (!latest?.script) throw new StudioError("SCRIPT_REQUIRED");
      const current = latest.script;
      const base = scriptPrompt(policy, current.topic, prepared.context);
      let next: Script | undefined;
      let meta: Awaited<ReturnType<typeof gatewayChat>> | undefined;
      for (const model of [
        "nvidia/nemotron-3.5-lightning-30b-a3b",
        "z-ai/glm-5.3-flash",
      ]) {
        try {
          meta = await gatewayChat({
            model,
            messages: [
              {
                role: "system",
                content: `${base.system}\n지금은 아래 기존 대본을 '수정 요청'대로 고친다. 수정 요청은 화자 본인이 직접 알려준 내용이라 '실제 경험'보다 우선한다. 요청이 사실을 바로잡는 것이면 그 사실과 어긋나는 모든 장면의 내레이션·자막·visual을 새 사실에 맞게 다시 쓴다. 요청과 관계없는 장면은 그대로 둔다. 요청을 반드시 반영해 기존과 달라져야 한다. 같은 JSON 형식 전체를 출력한다.`,
              },
              {
                role: "user",
                content: `수정 요청(최우선): ${input.instruction}\n\n${base.user}\n\n기존 대본(JSON):\n${JSON.stringify(current)}\n\n다시 한 번, 수정 요청: ${input.instruction}`,
              },
            ],
            temperature: 0.3,
          });
          const candidate = parseScript(meta.content, current.topic);
          // A "revision" identical to the current script means the model
          // ignored the request; try the next model instead of saving it.
          if (sameScenes(candidate, current)) continue;
          next = candidate;
          break;
        } catch (error) {
          if (!(error instanceof StudioError) || !error.retryable) throw error;
        }
      }
      if (!next || !meta) throw new StudioError("REVISE_NOT_APPLIED", true);
      const revised: Script = { ...next, episode: current.episode };
      const info = meta;
      await authenticated((tx) =>
        appendVersion(tx, ws, contentId, {
          script: revised,
          timeline: carryOver(current, revised, latest.timeline),
          models: {
            revised: {
              model: info.model,
              ms: info.ms,
              instruction: input.instruction,
            },
          },
        }),
      );
    } else if (input.action === "image") {
      const scene = latest?.script?.scenes[input.scene - 1];
      if (!scene) throw new StudioError("SCRIPT_REQUIRED");
      const planned =
        isToon(policy) && prepared.reference ? REFERENCE_MODEL : IMAGE_MODEL;
      if (prepared.limits.image + imageNeurons(planned) > NEURON_BUDGET)
        throw new StudioError("IMAGE_DAILY_LIMIT");
      const started = Date.now();
      const visual = input.instruction
        ? await reviseVisual(scene.visual, input.instruction)
        : scene.visual;
      let model = IMAGE_MODEL;
      let image: string | undefined;
      if (prepared.reference) {
        // Toon brands draw from the uploaded character board.
        model = REFERENCE_MODEL;
        const ref = await readObject(prepared.reference.key);
        for (let attempt = 0; attempt < 2 && !image; attempt++) {
          try {
            image = await generateWithReference(
              referencePrompt(visual),
              ref,
              REFERENCE_MODEL,
            );
          } catch (error) {
            if (!(error instanceof StudioError) || !error.retryable || attempt)
              throw error;
          }
        }
      } else {
        // The model intermittently returns no image; one retry is enough in practice.
        for (let attempt = 0; attempt < 2 && !image; attempt++) {
          const out = (await workersAI()
            .run(IMAGE_MODEL, {
              prompt: imagePrompt(policy, visual),
              steps: 8,
            })
            .catch(() => undefined)) as { image?: string } | undefined;
          image = out?.image;
        }
      }
      if (!image) throw new StudioError("IMAGE_MODEL_FAILED", true);
      const bytes = Buffer.from(image, "base64");
      const sha = await sha256Hex(bytes);
      const key = `media/${detail.content.channelId}/${contentId}/scene-${input.scene}-${sha.slice(0, 12)}.jpg`;
      await mediaBucket().put(key, bytes, {
        httpMetadata: { contentType: "image/jpeg" },
      });
      await authenticated(async (tx) => {
        const assetId = await registerAsset(tx, ws, {
          key,
          sha256: sha,
          mime: "image/jpeg",
          width: 1024,
          height: 1024,
          provenance: {
            kind: "image",
            model,
            provider: "cloudflare-workers-ai",
            scene: input.scene,
            ms: Date.now() - started,
          },
        });
        const fresh = await loadContent(tx, contentId);
        const timeline: Timeline = {
          images: {
            ...(fresh.latest?.timeline.images ?? {}),
            [String(input.scene)]: assetId,
          },
          voice: fresh.latest?.timeline.voice,
        };
        const models = (fresh.latest?.models ?? {}) as {
          images?: Record<string, unknown>;
        };
        // A corrected prompt becomes the scene's prompt in the new version.
        const freshScript = fresh.latest?.script;
        const script =
          input.instruction && freshScript
            ? {
                ...freshScript,
                scenes: freshScript.scenes.map((s, i) =>
                  i === input.scene - 1 ? { ...s, visual } : s,
                ),
              }
            : undefined;
        await appendVersion(tx, ws, contentId, {
          script,
          timeline,
          models: {
            images: {
              ...(models.images ?? {}),
              [String(input.scene)]: {
                model,
                ms: Date.now() - started,
                ...(input.instruction
                  ? { instruction: input.instruction }
                  : {}),
              },
            },
          },
        });
      });
    } else if (input.action === "voice") {
      if (!latest?.script) throw new StudioError("SCRIPT_REQUIRED");
      if (prepared.limits.voice >= DAILY_LIMITS.voice)
        throw new StudioError("VOICE_DAILY_LIMIT");
      const started = Date.now();
      // One TTS call per episode (free-tier quota); paragraph breaks give the
      // renderer natural pauses to align scene boundaries.
      const text = latest.script.scenes.map((s) => s.narration).join("\n\n");
      const speech = await gatewaySpeech(text, VOICE);
      const durationMs = wavDurationMs(speech.audio);
      const sha = await sha256Hex(speech.audio);
      const key = `media/${detail.content.channelId}/${contentId}/narration-${sha.slice(0, 12)}.wav`;
      await mediaBucket().put(key, speech.audio, {
        httpMetadata: { contentType: "audio/wav" },
      });
      await authenticated(async (tx) => {
        const assetId = await registerAsset(tx, ws, {
          key,
          sha256: sha,
          mime: "audio/wav",
          durationMs,
          provenance: {
            kind: "voice",
            model: speech.model,
            provider: "gemini-tts",
            voice: VOICE,
            ms: Date.now() - started,
          },
        });
        const fresh = await loadContent(tx, contentId);
        await appendVersion(tx, ws, contentId, {
          timeline: {
            images: fresh.latest?.timeline.images ?? {},
            voice: { assetId, durationMs, voice: VOICE },
          },
          models: {
            voice: {
              model: speech.model,
              voice: VOICE,
              ms: Date.now() - started,
            },
          },
        });
      });
    } else if (input.action === "render") {
      await authenticated((tx) => queueRender(tx, ws, contentId));
    } else if (input.action === "approve") {
      const done = detail.renders.find(
        (r) => r.versionId === latest?.id && r.status === "succeeded",
      );
      if (!done) throw new StudioError("RENDER_REQUIRED");
      await authenticated((tx) =>
        tx.query(
          "UPDATE studio.contents SET state = 'approved' WHERE id = $1",
          [contentId],
        ),
      );
    }
    return json(await authenticated((tx) => loadContent(tx, contentId)));
  } catch (error) {
    return apiError(error);
  }
}

/** Keep scene images whose prompt is unchanged; keep the voice only if no narration changed. */
function carryOver(old: Script, next: Script, timeline: Timeline): Timeline {
  const narrationChanged =
    old.scenes.length !== next.scenes.length ||
    old.scenes.some((s, i) => s.narration !== next.scenes[i].narration);
  const images: Record<string, string> = {};
  next.scenes.forEach((s, i) => {
    const asset = timeline.images[String(i + 1)];
    if (old.scenes[i]?.visual === s.visual && asset)
      images[String(i + 1)] = asset;
  });
  return { images, voice: narrationChanged ? undefined : timeline.voice };
}

/** Merge a (usually Korean) correction into the scene's English image prompt. */
async function reviseVisual(visual: string, instruction: string) {
  const out = await gatewayChat({
    messages: [
      {
        role: "system",
        content:
          "You edit English prompts for an image model. Apply the user's correction (it may be in Korean) to the prompt and output only the new English prompt, one paragraph, no quotes, no explanation. Rewrite or remove any phrase that conflicts with the correction (never keep both). Keep everything the correction does not mention. Do not describe the main character's hair color, eyes or body unless the correction asks.",
      },
      {
        role: "user",
        content: `Prompt: ${visual}\nCorrection: ${instruction}`,
      },
    ],
    maxTokens: 600,
    temperature: 0.2,
  });
  const text = out.content
    .replace(/^["'`\s]+|["'`\s]+$/g, "")
    .trim()
    .slice(0, 1200);
  if (text.length < 10)
    throw new StudioError("IMAGE_PROMPT_REVISE_FAILED", true);
  return text;
}
