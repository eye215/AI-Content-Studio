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
  mediaBucket,
  sha256Hex,
  wavDurationMs,
  workersAI,
} from "../../../../../server/production/runtime";
import {
  appendVersion,
  brandPolicy,
  DAILY_LIMITS,
  generatedToday,
  imagePrompt,
  loadContent,
  parseScript,
  queueRender,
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
            narration: z.string().trim().min(1).max(600),
            caption: z.string().trim().min(1).max(80),
            visual: z.string().trim().min(1).max(1200),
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
    })
    .strict(),
  z.object({ action: z.literal("voice") }).strict(),
  z.object({ action: z.literal("render") }).strict(),
  z.object({ action: z.literal("approve") }).strict(),
]);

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
        image: await generatedToday(tx, "image"),
        voice: await generatedToday(tx, "voice"),
      };
      const context =
        input.action === "script"
          ? await candidateContext(tx, contentId)
          : null;
      return { identity, detail, policy, limits, context };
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
      const result = script;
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
      const old = latest.script;
      const narrationChanged =
        old.scenes.length !== next.scenes.length ||
        old.scenes.some((s, i) => s.narration !== next.scenes[i].narration);
      const images: Record<string, string> = {};
      next.scenes.forEach((s, i) => {
        const prev = old.scenes[i];
        const asset = latest.timeline.images[String(i + 1)];
        if (prev && prev.visual === s.visual && asset)
          images[String(i + 1)] = asset;
      });
      await authenticated((tx) =>
        appendVersion(tx, ws, contentId, {
          script: next,
          timeline: {
            images,
            voice: narrationChanged ? undefined : latest.timeline.voice,
          },
          models: { edited: new Date().toISOString() },
        }),
      );
    } else if (input.action === "image") {
      const scene = latest?.script?.scenes[input.scene - 1];
      if (!scene) throw new StudioError("SCRIPT_REQUIRED");
      if (prepared.limits.image >= DAILY_LIMITS.image)
        throw new StudioError("IMAGE_DAILY_LIMIT");
      const started = Date.now();
      const out = (await workersAI().run(IMAGE_MODEL, {
        prompt: imagePrompt(policy, scene.visual),
        steps: 8,
      })) as { image?: string };
      if (!out?.image) throw new StudioError("IMAGE_MODEL_FAILED", true);
      const bytes = Buffer.from(out.image, "base64");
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
            model: IMAGE_MODEL,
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
        await appendVersion(tx, ws, contentId, {
          timeline,
          models: {
            images: {
              ...(models.images ?? {}),
              [String(input.scene)]: {
                model: IMAGE_MODEL,
                ms: Date.now() - started,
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
