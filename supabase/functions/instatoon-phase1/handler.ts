// Private capability-authenticated read gateway. No SQL, mutations, asset downloads or arbitrary providers.
const base = "https://tvckagbauogjbqrqoiey.supabase.co";
const columns: Record<string, string[]> = {
  story_archive: [
    "id",
    "story_no",
    "category",
    "title",
    "details",
    "provenance",
    "review_status",
    "created_at",
  ],
  episode_candidates: [
    "id",
    "candidate_no",
    "category",
    "title",
    "concept",
    "story_no",
    "review_status",
    "created_at",
  ],
  episodes: [
    "id",
    "character_id",
    "episode_no",
    "title",
    "synopsis",
    "script",
    "status",
    "created_at",
  ],
  scenes: [
    "id",
    "episode_id",
    "scene_no",
    "caption",
    "dialogue",
    "visual_prompt",
    "hair_style",
    "duration_seconds",
  ],
  characters: ["id", "slug", "name", "style", "created_at"],
  character_assets: [
    "id",
    "character_id",
    "kind",
    "storage_path",
    "metadata",
    "created_at",
  ],
  story_sources: [
    "id",
    "character_id",
    "source_key",
    "category",
    "title",
    "experience_summary",
    "provenance",
    "review_status",
    "episode_id",
    "created_at",
  ],
  ai_models: [
    "id",
    "provider",
    "model_id",
    "purpose",
    "endpoint",
    "enabled",
    "verified_free",
    "config",
  ],
};
type Options = {
  tokenHash: string;
  serviceKey: string;
  fetcher?: typeof fetch;
  production?: (input: {
    action: string;
    episodeId?: string;
  }) => Promise<unknown>;
};
const safeStatus = new Set([
  "missing_secret",
  "catalog_accessible",
  "catalog_error",
  "connection_error",
]);
function scrub(value: unknown, secret: string, key = ""): unknown {
  if (
    /token|password|authorization|api[-_]?key|credential|secret/i.test(key) &&
    !/^(secret_name|secret_ref|api_key_secret_name|credential_ref)$/.test(key)
  )
    return "[REDACTED]";
  if (typeof value === "string")
    return value
      .replaceAll(secret, "[REDACTED]")
      .replace(/\b(?:nvapi-|sb_secret_)[A-Za-z0-9_-]+/g, "[REDACTED]");
  if (Array.isArray(value)) return value.map((v) => scrub(v, secret));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, scrub(v, secret, k)]),
    );
  return value;
}
async function readJson(response: Response | Request, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) throw Error("response");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        await reader.cancel();
        throw Error("size");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let at = 0;
    for (const x of chunks) {
      bytes.set(x, at);
      at += x.length;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } finally {
    reader.releaseLock();
  }
}
function allowedPath(path: string, method: string) {
  if (
    path.length > 2048 ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("#")
  )
    return false;
  const url = new URL(path, base);
  if (url.origin !== base) return false;
  if (method === "POST")
    return url.pathname === "/functions/v1/nvidia-diagnostics" && !url.search;
  if (method !== "GET") return false;
  if (url.pathname === "/rest/v1/") return !url.search;
  if (/^\/storage\/v1\/bucket\/dahae-(assets|reels)$/.test(url.pathname))
    return !url.search;
  const table = url.pathname.replace(/^\/rest\/v1\//, ""),
    fields = columns[table];
  if (!fields || url.pathname !== `/rest/v1/${table}`) return false;
  for (const [key, value] of url.searchParams) {
    if (key === "select") {
      if (!value.split(",").every((k) => fields.includes(k))) return false;
    } else if (key === "order") {
      if (
        !value
          .split(",")
          .every(
            (k) =>
              fields.includes(k.replace(/\.asc$/, "")) && k.endsWith(".asc"),
          )
      )
        return false;
    } else if (key === "limit") {
      if (!/^(1|20)$/.test(value)) return false;
    } else if (key === "offset") {
      if (!/^\d{1,5}$/.test(value) || Number(value) > 10000) return false;
    } else if (
      ["title", "name", "model_id", "caption", "kind"].includes(key) &&
      fields.includes(key)
    ) {
      if (!value.startsWith("ilike.") || value.length > 120) return false;
    } else if (key === "id") {
      if (!/^eq\.[A-Za-z0-9_.:-]{1,128}$/.test(value)) return false;
    } else return false;
  }
  return url.searchParams.has("select") && url.searchParams.has("limit");
}
export function createGateway({
  tokenHash,
  serviceKey,
  fetcher = fetch,
  production,
}: Options) {
  let lastCatalog = 0;
  return async (request: Request) => {
    const headers: Record<string, string> = {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
      reply = (status: number, value: unknown) =>
        Response.json(value, { status, headers });
    if (!/^[a-f0-9]{64}$/.test(tokenHash) || !serviceKey)
      return reply(503, { error: "not_configured" });
    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    if (!token) return reply(401, { error: "unauthorized" });
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
      ),
    )
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    let difference = 0;
    for (let i = 0; i < 64; i++)
      difference |= digest.charCodeAt(i) ^ tokenHash.charCodeAt(i);
    if (difference !== 0) return reply(403, { error: "forbidden" });
    if (request.method !== "POST")
      return reply(405, { error: "post_required" });
    try {
      const body = await readJson(request, 12_000_000);
      if (
        !body ||
        typeof body.path !== "string" ||
        typeof body.method !== "string" ||
        Object.keys(body).some(
          (k) => !["path", "method", "payload"].includes(k),
        ) ||
        !(
          allowedPath(body.path, body.method) ||
          (production &&
            body.method === "POST" &&
            body.path === "/instatoon/production")
        )
      )
        return reply(400, { error: "invalid_request" });
      if (body.path === "/instatoon/production" && production) {
        const p = body.payload;
        if (
          !p ||
          ![
            "test",
            "storyboard",
            "character_image",
            "scene_video",
            "character_qc",
            "post",
            "video_qc",
          ].includes(p.action) ||
          Object.keys(p).some(
            (k) =>
              ![
                "action",
                "episodeId",
                "task",
                "alternative",
                "scene",
                "reference",
                "images",
                "captions",
                "contexts",
              ].includes(k),
          )
        )
          return reply(400, { error: "invalid_request" });
        return reply(200, await production(p));
      }
      if (body.payload !== undefined)
        return reply(400, { error: "invalid_request" });
      const catalog = body.method === "POST";
      if (catalog) {
        if (Date.now() - lastCatalog < 60_000)
          return reply(429, { error: "catalog_cooldown" });
        lastCatalog = Date.now();
      }
      const upstream = await fetcher(base + body.path, {
        method: body.method,
        headers: {
          apikey: serviceKey,
          authorization: `Bearer ${serviceKey}`,
          Accept:
            body.path === "/rest/v1/"
              ? "application/openapi+json"
              : "application/json",
          Prefer: "count=exact",
          ...(catalog ? { "content-type": "application/json" } : {}),
        },
        ...(catalog ? { body: "{}" } : {}),
        signal: AbortSignal.timeout(catalog ? 20_000 : 10_000),
        redirect: "error",
        cache: "no-store",
      });
      if (!upstream.ok) {
        await upstream.body?.cancel();
        return reply(
          [401, 403].includes(upstream.status) ? 502 : upstream.status,
          { error: "upstream_failed" },
        );
      }
      let value = await readJson(upstream, 2_097_152);
      if (body.path === "/rest/v1/") {
        if (!value?.definitions)
          return reply(502, { error: "schema_unavailable" });
        value = {
          definitions: Object.fromEntries(
            Object.entries(columns).map(([table, fields]) => [
              table,
              {
                properties: Object.fromEntries(
                  fields
                    .filter((k) => value.definitions[table]?.properties?.[k])
                    .map((k) => [k, value.definitions[table].properties[k]]),
                ),
              },
            ]),
          ),
        };
      } else if (catalog) {
        if (!Array.isArray(value.results) || value.results.length !== 8)
          return reply(502, { error: "diagnostic_response_invalid" });
        value = {
          kind: "catalog",
          results: value.results.map((r: Record<string, unknown>) => ({
            name: typeof r.name === "string" ? r.name : "",
            status: safeStatus.has(String(r.status))
              ? r.status
              : "connection_error",
            ...(Number.isInteger(r.http_status)
              ? { http_status: r.http_status }
              : {}),
          })),
          inferenceVerified: false,
        };
      }
      const range = upstream.headers.get("content-range");
      if (range && /^(\*|\d+-\d+)\/(\*|\d+)$/.test(range))
        headers["content-range"] = range;
      return reply(200, scrub(value, serviceKey));
    } catch {
      return reply(502, { error: "request_failed" });
    }
  };
}
