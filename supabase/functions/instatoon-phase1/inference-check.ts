// Fixed NVIDIA endpoint and user-specified shared secret. Never paid/model/key fallback.
const base = "https://tvckagbauogjbqrqoiey.supabase.co";
type Model = {
  model_id: string;
  purpose: string;
  verified_free?: boolean;
  config: { secret_name?: string };
  endpoint: string | null;
};
type Options = {
  serviceKey: string;
  getSecret: (name: string) => string | undefined;
  fetcher?: typeof fetch;
};
export function createInferenceCheck({
  serviceKey,
  getSecret,
  fetcher = fetch,
}: Options) {
  let lastCall = 0;
  return async (input: { action: string; episodeId?: string }) => {
    const read = async (path: string) => {
      const r = await fetcher(base + path, {
        headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` },
        signal: AbortSignal.timeout(10000),
        redirect: "error",
      });
      if (!r.ok) throw Error("source_unavailable");
      return r.json();
    };
    let models: Model[];
    try {
      models = (await read(
        "/rest/v1/ai_models?select=model_id,purpose,verified_free,config,endpoint&provider=eq.nvidia",
      )) as Model[];
    } catch {
      return { status: "source_unavailable" };
    }
    if (!Array.isArray(models)) return { status: "source_unavailable" };
    const credentials = models.map((m) => {
      if (m.verified_free !== true)
        return { m, status: "free_model_not_verified", key: "" };
      let key: string | undefined;
      try {
        key = getSecret("NVIDIA_AI_API_KEY")?.trim();
      } catch {
        return { m, status: "secret_lookup_failed", key: "" };
      }
      return {
        m,
        key: key || "",
        status: !key
          ? "missing_secret"
          : /^[\x21-\x7e]+$/.test(key)
            ? "ready"
            : "invalid_secret_format",
      };
    });
    if (input.action === "test") {
      if (Date.now() - lastCall < 60000) return { status: "cooldown" };
      lastCall = Date.now();
      const results = await Promise.all(
        credentials.map(async ({ m, key, status }) => {
          const result = {
            model: m.model_id,
            secretName: "NVIDIA_AI_API_KEY",
            status,
            inferenceVerified: false,
          };
          if (status !== "ready") return result;
          if (
            !["script", "text", "vision", "multimodal", "safety"].includes(
              m.purpose,
            )
          )
            return { ...result, status: "not_text_model" };
          try {
            const r = await fetcher(
              "https://integrate.api.nvidia.com/v1/chat/completions",
              {
                method: "POST",
                headers: {
                  authorization: `Bearer ${key}`,
                  "content-type": "application/json",
                },
                body: JSON.stringify({
                  model: m.model_id,
                  messages: [{ role: "user", content: "Reply with OK only." }],
                  max_tokens: 16,
                  temperature: 0,
                  stream: false,
                }),
                signal: AbortSignal.timeout(45000),
                redirect: "error",
              },
            );
            if (!r.ok) {
              await r.body?.cancel();
              return {
                ...result,
                status: "inference_failed",
                httpStatus: r.status,
              };
            }
            const value = await r.json();
            const message = value.choices?.[0]?.message?.content;
            const outputCharacters =
              typeof message === "string" ? message.trim().length : 0;
            return {
              ...result,
              status:
                outputCharacters > 0
                  ? "inference_succeeded"
                  : value.choices?.[0]?.finish_reason === "length"
                    ? "token_limit"
                    : "invalid_response",
              inferenceVerified: outputCharacters > 0,
              outputCharacters,
              httpStatus: r.status,
            };
          } catch {
            return { ...result, status: "connection_error" };
          }
        }),
      );
      return {
        status: "tested",
        results,
        checkedAt: new Date().toISOString(),
        paidFallback: false,
      };
    }
    return { status: "script_egress_requires_approval" };
  };
}
