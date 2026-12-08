import { z } from "zod";
import type { SessionIdentity } from "../auth/session";
import { StudioError } from "../errors";

export const INSTATOON_PROJECT = "tvckagbauogjbqrqoiey";
export const tables = [
  "story_archive",
  "episode_candidates",
  "episodes",
  "scenes",
  "characters",
  "character_assets",
  "story_sources",
  "ai_models",
] as const;
export type InstatoonTable = (typeof tables)[number];
export type InstatoonRecord = {
  id: string;
  title: string;
  fields: Record<string, unknown>;
};
export type InstatoonPage = {
  table: InstatoonTable;
  rows: InstatoonRecord[];
  page: number;
  pageSize: number;
  total: number | null;
  searchColumn: string | null;
};
type Environment = Readonly<Record<string, string | undefined>>;
type Config = {
  url: string;
  key: string;
  workspaceId: string;
  mode: "direct" | "bridge";
};
const configSchema = z.object({
  url: z.literal(`https://${INSTATOON_PROJECT}.supabase.co`),
  key: z.string().min(20),
  workspaceId: z.uuid(),
  mode: z.enum(["direct", "bridge"]),
});
export function readInstatoonConfig(
  env: Environment = process.env,
): Config | null {
  if (
    !env.INSTATOON_SUPABASE_SERVER_KEY &&
    !env.INSTATOON_SUPABASE_BRIDGE_TOKEN &&
    !env.INSTATOON_WORKSPACE_ID
  )
    return null;
  if (env.INSTATOON_SUPABASE_SERVER_KEY && env.INSTATOON_SUPABASE_BRIDGE_TOKEN)
    throw new StudioError("INSTATOON_CONFIGURATION_INVALID");
  const parsed = configSchema.safeParse({
    url:
      env.INSTATOON_SUPABASE_URL || `https://${INSTATOON_PROJECT}.supabase.co`,
    key:
      env.INSTATOON_SUPABASE_BRIDGE_TOKEN || env.INSTATOON_SUPABASE_SERVER_KEY,
    mode: env.INSTATOON_SUPABASE_BRIDGE_TOKEN ? "bridge" : "direct",
    workspaceId: env.INSTATOON_WORKSPACE_ID,
  });
  if (!parsed.success) throw new StudioError("INSTATOON_CONFIGURATION_INVALID");
  return parsed.data;
}
const sensitive =
  /token|password|authorization|cookie|api[-_]?key|credential|secret/i;
const reference =
  /^(secret_name|secret_ref|api_key_secret_name|credential_ref)$/;
function safeValue(
  value: unknown,
  key: string,
  secret: string,
  depth = 0,
): unknown {
  if (depth > 8) return "[NESTING LIMIT]";
  if (sensitive.test(key) && !reference.test(key)) return "[REDACTED]";
  if (
    reference.test(key) &&
    (typeof value !== "string" ||
      !/^[A-Za-z][A-Za-z0-9 ._/-]{0,127}$/.test(value))
  )
    return "[REDACTED]";
  if (typeof value === "string")
    return value
      .replaceAll(secret, "[REDACTED]")
      .replace(/\b(?:nvapi-|sb_secret_)[A-Za-z0-9_-]+/g, "[REDACTED]")
      .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]");
  if (Array.isArray(value))
    return value.map((v) => safeValue(v, "", secret, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        safeValue(v, k, secret, depth + 1),
      ]),
    );
  return value;
}
export function publicRecord(
  row: Record<string, unknown>,
  secret: string,
): InstatoonRecord {
  if (!["string", "number"].includes(typeof row.id))
    throw new StudioError("INSTATOON_SCHEMA_UNVERIFIED");
  const fields = Object.fromEntries(
    Object.entries(row)
      .filter(([k]) => !sensitive.test(k) || reference.test(k))
      .map(([k, v]) => [k, safeValue(v, k, secret)]),
  );
  const title = [
    "title",
    "name",
    "model_id",
    "episode_title",
    "story_title",
    "caption",
    "kind",
  ]
    .map((k) => fields[k])
    .find((v) => typeof v === "string" && v.length > 0);
  return {
    id: String(row.id),
    title: typeof title === "string" ? title : String(row.id),
    fields,
  };
}
const swaggerSchema = z
  .object({
    definitions: z.record(
      z.string(),
      z
        .object({
          properties: z.record(
            z.string(),
            z.object({ type: z.string().optional() }).passthrough(),
          ),
        })
        .passthrough(),
    ),
  })
  .passthrough();
type Swagger = z.infer<typeof swaggerSchema>;
export class InstatoonClient {
  private schema: Promise<Swagger> | undefined;
  constructor(
    private readonly config: Config,
    private readonly fetcher: typeof fetch = fetch,
  ) {}
  authorize(identity: SessionIdentity) {
    if (identity.workspaceId !== this.config.workspaceId)
      throw new StudioError("WORKSPACE_ACCESS_DENIED");
  }
  async request(
    identity: SessionIdentity,
    path: string,
    init: {
      method: "GET" | "POST";
      body?: string;
      diagnostic?: boolean;
      production?: boolean;
    },
  ): Promise<{ value: unknown; response: Response }> {
    this.authorize(identity);
    if (
      !(
        (init.method === "GET" &&
          (path.startsWith("/rest/v1/") ||
            /^\/storage\/v1\/bucket\/dahae-(assets|reels)$/.test(path))) ||
        (init.method === "POST" &&
          init.diagnostic &&
          (path === "/functions/v1/nvidia-diagnostics" ||
            (init.production && path === "/instatoon/production")))
      )
    )
      throw new StudioError("INVALID_REQUEST");
    const headers: Record<string, string> = {
      apikey: this.config.key,
      Accept:
        path === "/rest/v1/" ? "application/openapi+json" : "application/json",
      Prefer: "count=exact",
    };
    // Modern secret keys are sent as apikey, never masqueraded as JWTs.
    if (this.config.key.split(".").length === 3)
      headers.Authorization = `Bearer ${this.config.key}`;
    if (init.body) headers["Content-Type"] = "application/json";
    const bridge = this.config.mode === "bridge";
    if (bridge) {
      delete headers.apikey;
      headers.Authorization = `Bearer ${this.config.key}`;
      headers["Content-Type"] = "application/json";
    }
    let response: Response;
    try {
      response = await this.fetcher(
        this.config.url + (bridge ? "/functions/v1/instatoon-phase1" : path),
        {
          method: bridge ? "POST" : init.method,
          headers,
          body: bridge
            ? JSON.stringify({
                path,
                method: init.method,
                ...(init.production
                  ? { payload: JSON.parse(init.body || "{}") }
                  : {}),
              })
            : init.body,
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(
            init.production ? 180_000 : init.diagnostic ? 30_000 : 10_000,
          ),
        },
      );
    } catch {
      throw new StudioError("INSTATOON_UNAVAILABLE", true);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new StudioError(
        [401, 403].includes(response.status)
          ? "INSTATOON_ACCESS_DENIED"
          : "INSTATOON_UPSTREAM_FAILED",
        [429, 502, 503, 504].includes(response.status),
      );
    }
    const reader = response.body?.getReader();
    if (!reader) throw new StudioError("INSTATOON_RESPONSE_INVALID");
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > (init.production ? 24_000_000 : 2_097_152)) {
          await reader.cancel();
          throw new StudioError("INSTATOON_RESPONSE_INVALID");
        }
        chunks.push(value);
      }
      const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      return { value, response };
    } catch (error) {
      if (error instanceof StudioError) throw error;
      throw new StudioError("INSTATOON_RESPONSE_INVALID");
    } finally {
      reader.releaseLock();
    }
  }
  private async columns(identity: SessionIdentity, table: InstatoonTable) {
    this.authorize(identity);
    this.schema ??= this.request(identity, "/rest/v1/", { method: "GET" }).then(
      (r) => {
        const s = swaggerSchema.safeParse(r.value);
        if (!s.success) throw new StudioError("INSTATOON_SCHEMA_UNVERIFIED");
        return s.data;
      },
    );
    const properties = (await this.schema).definitions[table]?.properties;
    if (!properties?.id) throw new StudioError("INSTATOON_SCHEMA_UNVERIFIED");
    return properties;
  }
  async list(
    identity: SessionIdentity,
    table: InstatoonTable,
    page = 0,
    search = "",
  ): Promise<InstatoonPage> {
    this.authorize(identity);
    if (
      !tables.includes(table) ||
      !Number.isInteger(page) ||
      page < 0 ||
      page > 500 ||
      search.length > 100
    )
      throw new StudioError("INVALID_REQUEST");
    const columns = await this.columns(identity, table),
      names = Object.keys(columns).filter(
        (k) =>
          /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) &&
          (!sensitive.test(k) || reference.test(k)),
      );
    const searchColumn =
      [
        "title",
        "name",
        "model_id",
        "episode_title",
        "story_title",
        "caption",
        "kind",
      ].find((k) => columns[k]?.type === "string") ?? null;
    const sequence =
      table === "episodes"
        ? ["episode_number", "episode_no", "sequence", "sort_order"].find(
            (k) => columns[k]?.type === "integer",
          )
        : (
            {
              story_archive: "story_no",
              episode_candidates: "candidate_no",
              scenes: "scene_no",
            } as Record<string, string>
          )[table];
    const params = new URLSearchParams({
      select: names.join(","),
      order:
        sequence && columns[sequence] ? `${sequence}.asc,id.asc` : "id.asc",
      offset: String(page * 20),
      limit: "20",
    });
    if (search.trim()) {
      if (!searchColumn) throw new StudioError("INSTATOON_SEARCH_UNAVAILABLE");
      params.set(searchColumn, `ilike.*${search.replace(/[%*]/g, "").trim()}*`);
    }
    const { value, response } = await this.request(
      identity,
      `/rest/v1/${table}?${params}`,
      { method: "GET" },
    );
    if (
      !Array.isArray(value) ||
      value.length > 20 ||
      value.some((v) => !v || typeof v !== "object" || Array.isArray(v))
    )
      throw new StudioError("INSTATOON_RESPONSE_INVALID");
    const range = response.headers.get("content-range")?.match(/\/(\d+)$/);
    return {
      table,
      rows: value.map((v) => publicRecord(v, this.config.key)),
      page,
      pageSize: 20,
      total: range ? Number(range[1]) : null,
      searchColumn,
    };
  }
  async model(identity: SessionIdentity, id: string) {
    if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(id))
      throw new StudioError("INVALID_REQUEST");
    const columns = await this.columns(identity, "ai_models"),
      names = Object.keys(columns).filter(
        (k) =>
          /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) &&
          (!sensitive.test(k) || reference.test(k)),
      );
    const query = new URLSearchParams({
      select: names.join(","),
      id: `eq.${id}`,
      limit: "1",
    });
    const { value } = await this.request(
      identity,
      `/rest/v1/ai_models?${query}`,
      { method: "GET" },
    );
    if (!Array.isArray(value) || value.length !== 1)
      throw new StudioError("NOT_FOUND");
    const model = publicRecord(value[0], this.config.key);
    if (model.id !== id) throw new StudioError("INSTATOON_RESPONSE_INVALID");
    return model;
  }
  async privateBuckets(identity: SessionIdentity) {
    return Promise.all(
      ["dahae-assets", "dahae-reels"].map(async (name) => {
        const { value } = await this.request(
          identity,
          `/storage/v1/bucket/${name}`,
          { method: "GET" },
        );
        if (
          !value ||
          typeof value !== "object" ||
          !("public" in value) ||
          value.public !== false
        )
          throw new StudioError("INSTATOON_BUCKET_NOT_PRIVATE");
        return { name, public: false as const };
      }),
    );
  }
}

// Audited deployed nvidia-diagnostics v1. Its eight GET /v1/models requests do not test inference.
export const verifiedDiagnosticContract = {
  kind: "catalog",
  deployedVersion: 1,
  sourceBundleSha256:
    "96bdf972f99437e3980706c94e55f43b4ef32bf908b5391c94ff4023235b3d6b",
} as const;
let lastDiagnostic = 0;
const catalogSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string().max(128),
        status: z.enum([
          "missing_secret",
          "catalog_accessible",
          "catalog_error",
          "connection_error",
        ]),
        http_status: z.number().int().min(100).max(599).optional(),
      }),
    )
    .length(8),
});
export async function runCatalogDiagnostics(
  client: InstatoonClient,
  identity: SessionIdentity,
) {
  client.authorize(identity);
  if (identity.role !== "admin") throw new StudioError("FORBIDDEN");
  const models = await client.list(identity, "ai_models");
  if (models.total !== 8 || models.rows.length !== 8)
    throw new StudioError("INSTATOON_MODEL_NOT_APPROVED");
  const expected = new Map(
    models.rows.map((m) => {
      const c = m.fields.config as Record<string, unknown> | null;
      return [c?.secret_name, m];
    }),
  );
  if (
    expected.size !== 8 ||
    [...expected.keys()].some((n) => typeof n !== "string")
  )
    throw new StudioError("INSTATOON_SCHEMA_UNVERIFIED");
  if (Date.now() - lastDiagnostic < 60_000)
    throw new StudioError("INSTATOON_DIAGNOSTICS_LIMIT");
  lastDiagnostic = Date.now();
  const start = Date.now(),
    { value } = await client.request(
      identity,
      "/functions/v1/nvidia-diagnostics",
      { method: "POST", body: "{}", diagnostic: true },
    ),
    parsed = catalogSchema.safeParse(value);
  if (
    !parsed.success ||
    new Set(parsed.data.results.map((r) => r.name)).size !== 8 ||
    parsed.data.results.some((r) => !expected.has(r.name))
  )
    throw new StudioError("INSTATOON_RESPONSE_INVALID");
  return {
    kind: "catalog" as const,
    inferenceVerified: false as const,
    allCatalogAccessible: parsed.data.results.every(
      (r) => r.status === "catalog_accessible",
    ),
    results: parsed.data.results.map((r) => ({
      modelId: expected.get(r.name)?.id,
      model: expected.get(r.name)?.fields.model_id,
      ...r,
    })),
    elapsedMs: Date.now() - start,
    checkedAt: new Date().toISOString(),
    contract: verifiedDiagnosticContract,
  };
}
