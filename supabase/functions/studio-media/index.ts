// studio-media: server-side AI gateway for the web studio.
// - action "chat": NVIDIA text models (allowlisted, verified free) for scripts and posts.
// - action "tts":  Korean narration via Gemini TTS (free tier), returned as WAV.
// - action "models": lists the Gemini TTS and image models this key can use.
// Keys stay in Supabase secrets (NVIDIA_AI_API_KEY, Gemini-api). Callers must send
// the shared STUDIO_MEDIA_TOKEN in x-studio-token; the Worker holds it as a secret.

const GEMINI = "https://generativelanguage.googleapis.com/v1beta";
const NVIDIA = "https://integrate.api.nvidia.com/v1/chat/completions";
const CHAT_MODELS = new Set([
  "nvidia/nemotron-3.5-lightning-30b-a3b",
  "z-ai/glm-5.3-flash",
  "nvidia/nemotron-3.5-bolt-e4b",
]);
const TTS_MODELS = new Set([
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
  "gemini-2.5-flash-preview-tts",
]);

function safeEqual(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function wav(pcm: Uint8Array, rate: number) {
  const h = new DataView(new ArrayBuffer(44));
  const w = (o: number, s: string) =>
    [...s].forEach((c, i) => {
      h.setUint8(o + i, c.charCodeAt(0));
    });
  w(0, "RIFF");
  h.setUint32(4, 36 + pcm.length, true);
  w(8, "WAVE");
  w(12, "fmt ");
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, 1, true);
  h.setUint32(24, rate, true);
  h.setUint32(28, rate * 2, true);
  h.setUint16(32, 2, true);
  h.setUint16(34, 16, true);
  w(36, "data");
  h.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(h.buffer));
  out.set(pcm, 44);
  return out;
}
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { "Content-Type": "application/json" },
  });

async function chat(body: Record<string, unknown>) {
  const key = Deno.env.get("NVIDIA_AI_API_KEY")?.trim();
  if (!key) return json({ error: "nvidia_key_missing" }, 500);
  const model = String(body.model ?? "nvidia/nemotron-3.5-lightning-30b-a3b");
  if (!CHAT_MODELS.has(model)) return json({ error: "model_not_allowed" }, 400);
  const messages = Array.isArray(body.messages)
    ? body.messages.slice(0, 8)
    : [];
  if (!messages.length) return json({ error: "messages_required" }, 400);
  const started = Date.now();
  const r = await fetch(NVIDIA, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: Math.min(Number(body.max_tokens ?? 3000), 6000),
      temperature: Number(body.temperature ?? 0.5),
      chat_template_kwargs: { enable_thinking: false },
    }),
  });
  const d = await r.json().catch(() => null);
  const content = d?.choices?.[0]?.message?.content;
  if (!r.ok || typeof content !== "string" || !content.trim())
    return json(
      {
        error: "nvidia_failed",
        status: r.status,
        detail: String(d?.detail ?? d?.error?.message ?? "").slice(0, 300),
      },
      502,
    );
  return json({
    model,
    content,
    finish: d.choices[0].finish_reason,
    usage: d.usage ?? null,
    ms: Date.now() - started,
  });
}

async function tts(body: Record<string, unknown>) {
  const key = Deno.env.get("Gemini-api") ?? Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "gemini_key_missing" }, 500);
  const text = String(body.text ?? "").slice(0, 5000);
  if (!text.trim()) return json({ error: "text_required" }, 400);
  const model = String(body.model ?? "gemini-3.8-flash-tts");
  if (!TTS_MODELS.has(model)) return json({ error: "model_not_allowed" }, 400);
  const r = await fetch(`${GEMINI}/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      // No spoken style preamble: Gemini TTS reads non-English instructions aloud.
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: String(body.voice ?? "Charon") },
          },
        },
      },
    }),
  });
  const d = await r.json().catch(() => null);
  const part = d?.candidates?.[0]?.content?.parts?.find(
    (p: { inlineData?: unknown }) => p.inlineData,
  );
  if (!r.ok || !part)
    return json(
      {
        error: r.status === 429 ? "tts_quota_exceeded" : "gemini_failed",
        status: r.status,
        detail: String(d?.error?.message ?? "").slice(0, 200),
      },
      r.status === 429 ? 429 : 502,
    );
  const pcm = Uint8Array.from(atob(part.inlineData.data), (c) =>
    c.charCodeAt(0),
  );
  const m = /rate=(\d+)/.exec(part.inlineData.mimeType ?? "");
  return new Response(wav(pcm, m ? Number(m[1]) : 24000), {
    headers: { "Content-Type": "audio/wav", "x-model": model },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (
    !safeEqual(
      req.headers.get("x-studio-token") ?? "",
      Deno.env.get("STUDIO_MEDIA_TOKEN") ?? "",
    )
  )
    return json({ error: "unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  if (body.action === "chat") return chat(body);
  if (body.action === "tts") return tts(body);
  if (body.action === "models") {
    const key = Deno.env.get("Gemini-api") ?? "";
    const r = await fetch(`${GEMINI}/models?pageSize=200`, {
      headers: { "x-goog-api-key": key },
    });
    const d = await r.json();
    return json({
      status: r.status,
      models: (d.models ?? [])
        .map((m: { name: string }) => m.name)
        .filter((n: string) => /tts|image/i.test(n)),
    });
  }
  return json({ error: "unknown_action" }, 400);
});
