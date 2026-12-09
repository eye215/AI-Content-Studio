import { StudioError } from "../errors";

/** Minimal shapes of the Cloudflare bindings the studio uses. */
export type R2Object = {
  body: ReadableStream;
  size: number;
  httpMetadata?: { contentType?: string };
  range?: { offset: number; length: number };
};
export type MediaBucket = {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(
    key: string,
    options?: { range?: { offset: number; length?: number } },
  ): Promise<R2Object | null>;
  head(key: string): Promise<{ size: number } | null>;
};
export type WorkersAI = {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
};
type StudioBindings = { AI?: WorkersAI; MEDIA?: MediaBucket };

/** The per-request context @opennextjs/cloudflare stores (same as getCloudflareContext()). */
function cloudflareEnv(): StudioBindings | undefined {
  const context = (globalThis as Record<symbol, unknown>)[
    Symbol.for("__cloudflare-context__")
  ] as { env?: StudioBindings } | undefined;
  return context?.env;
}
export function mediaBucket(): MediaBucket {
  const bucket = cloudflareEnv()?.MEDIA;
  if (!bucket) throw new StudioError("MEDIA_STORAGE_UNAVAILABLE");
  return bucket;
}
export function workersAI(): WorkersAI {
  const ai = cloudflareEnv()?.AI;
  if (!ai) throw new StudioError("IMAGE_RUNTIME_UNAVAILABLE");
  return ai;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    data instanceof Uint8Array ? new Uint8Array(data) : data,
  );
  return Buffer.from(digest).toString("hex");
}

/** Server-side AI gateway (Supabase Edge Function `studio-media`); keys never reach the Worker. */
function gateway() {
  const url = process.env.STUDIO_MEDIA_URL;
  const token = process.env.STUDIO_MEDIA_TOKEN;
  if (!url || !token) throw new StudioError("AI_GATEWAY_NOT_CONFIGURED");
  return { url, token };
}
export async function gatewayChat(input: {
  messages: { role: "system" | "user"; content: string }[];
  model?: string;
  maxTokens?: number;
  temperature?: number;
}) {
  const { url, token } = gateway();
  const response = await fetch(url, {
    method: "POST",
    headers: { "x-studio-token": token, "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "chat",
      model: input.model ?? "nvidia/nemotron-3.5-lightning-30b-a3b",
      messages: input.messages,
      max_tokens: input.maxTokens ?? 4000,
      temperature: input.temperature ?? 0.5,
    }),
  });
  const data = (await response.json().catch(() => null)) as {
    content?: string;
    model?: string;
    ms?: number;
    usage?: unknown;
    finish?: string;
  } | null;
  if (!response.ok || !data?.content)
    throw new StudioError("SCRIPT_MODEL_FAILED", true);
  return {
    content: data.content,
    model: data.model ?? "",
    ms: data.ms ?? 0,
    usage: data.usage ?? null,
    finish: data.finish ?? "",
  };
}
export async function gatewaySpeech(text: string, voice: string) {
  const { url, token } = gateway();
  const response = await fetch(url, {
    method: "POST",
    headers: { "x-studio-token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "tts", text, voice }),
  });
  if (response.status === 429) throw new StudioError("VOICE_DAILY_LIMIT", true);
  if (!response.ok || response.headers.get("content-type") !== "audio/wav")
    throw new StudioError("VOICE_MODEL_FAILED", true);
  return {
    audio: await response.arrayBuffer(),
    model: response.headers.get("x-model") ?? "",
  };
}

/** PCM WAV duration from its header (fmt byte rate + data size). */
export function wavDurationMs(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  const byteRate = view.getUint32(28, true);
  const dataSize = view.getUint32(40, true);
  if (!byteRate || !dataSize) throw new StudioError("VOICE_MODEL_FAILED");
  return Math.round((dataSize / byteRate) * 1000);
}

/** Stream an R2 object; honours single Range requests (Safari needs 206 for video). */
export async function streamObject(
  request: Request,
  key: string,
  mime: string,
  filename?: string,
) {
  const bucket = mediaBucket();
  const head = await bucket.head(key);
  if (!head) throw new StudioError("NOT_FOUND");
  const total = head.size;
  const headers = new Headers({
    "Content-Type": mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  });
  if (filename)
    headers.set(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
  const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (match && (match[1] || match[2])) {
    let start = match[1] ? Number(match[1]) : total - Number(match[2]);
    let end = match[1] && match[2] ? Number(match[2]) : total - 1;
    start = Math.max(0, start);
    end = Math.min(end, total - 1);
    if (start > end || start >= total)
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      });
    const part = await bucket.get(key, {
      range: { offset: start, length: end - start + 1 },
    });
    if (!part) throw new StudioError("NOT_FOUND");
    headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(part.body, { status: 206, headers });
  }
  const object = await bucket.get(key);
  if (!object) throw new StudioError("NOT_FOUND");
  headers.set("Content-Length", String(total));
  return new Response(object.body, { status: 200, headers });
}

/**
 * FLUX.2 klein takes reference images through a multipart body. On the
 * Workers Free plan usage beyond the daily neuron allocation is refused
 * (error 4006), never billed.
 */
export async function generateWithReference(
  prompt: string,
  reference: { bytes: Uint8Array; mime: string },
  model = "@cf/black-forest-labs/flux-2-klein-4b",
) {
  const form = new FormData();
  form.append("prompt", prompt);
  form.append(
    "input_image_0",
    new Blob([new Uint8Array(reference.bytes)], { type: reference.mime }),
    "reference.jpg",
  );
  form.append("width", "1024");
  form.append("height", "1024");
  const encoded = new Response(form);
  try {
    const out = (await workersAI().run(model, {
      multipart: {
        body: encoded.body,
        contentType: encoded.headers.get("content-type") ?? "",
      },
    })) as { image?: string };
    if (!out?.image) throw new StudioError("IMAGE_MODEL_FAILED", true);
    return out.image;
  } catch (error) {
    if (error instanceof StudioError) throw error;
    if (/4006|daily free allocation/i.test(String(error)))
      throw new StudioError("IMAGE_DAILY_LIMIT");
    throw new StudioError("IMAGE_MODEL_FAILED", true);
  }
}

export async function readObject(key: string) {
  const object = await mediaBucket().get(key);
  if (!object) throw new StudioError("NOT_FOUND");
  return {
    bytes: new Uint8Array(await new Response(object.body).arrayBuffer()),
    mime: object.httpMetadata?.contentType ?? "image/jpeg",
  };
}
