// Fixed NVIDIA trial endpoint, registered secret references only. Never paid fallback.
const base = "https://tvckagbauogjbqrqoiey.supabase.co";
type Model = {
  model_id: string;
  purpose: string;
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
        "/rest/v1/ai_models?select=model_id,purpose,config,endpoint&provider=eq.nvidia",
      )) as Model[];
    } catch {
      return { status: "source_unavailable" };
    }
    if (!Array.isArray(models)) return { status: "source_unavailable" };
    const credentials = models.map((m) => {
      let key: string | undefined;
      try {
        key = getSecret(m.config?.secret_name || "")?.trim();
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
            secretName: m.config.secret_name,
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
            return {
              ...result,
              status:
                typeof value.choices?.[0]?.message?.content === "string"
                  ? "inference_succeeded"
                  : "invalid_response",
              inferenceVerified:
                typeof value.choices?.[0]?.message?.content === "string",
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
