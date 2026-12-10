import { StudioError } from "../errors";

/**
 * Authenticates the GitHub Actions renderer without a stored secret: each run
 * mints a short-lived OIDC JWT signed by GitHub; only this repository's
 * default-branch workflows with the studio audience are accepted.
 */
const ISSUER = "https://token.actions.githubusercontent.com";
export const RENDER_AUDIENCE = "ai-content-studio-render";
const REPOSITORY = "eye215/ai-content-studio";
const workflowRef = (file: string) =>
  new RegExp(
    `^eye215/ai-content-studio/\\.github/workflows/${file.replace(".", "\\.")}@refs/heads/main$`,
    "i",
  );
const WORKFLOW_REF = workflowRef("render.yml");

type Jwk = JsonWebKey & { kid?: string };
let jwksCache: { at: number; keys: Jwk[] } | undefined;
async function signingKeys(force = false) {
  if (!force && jwksCache && Date.now() - jwksCache.at < 3_600_000)
    return jwksCache.keys;
  const res = await fetch(`${ISSUER}/.well-known/jwks`);
  if (!res.ok) throw new StudioError("RENDER_AUTH_UNAVAILABLE", true);
  const body = (await res.json()) as { keys?: Jwk[] };
  jwksCache = { at: Date.now(), keys: body.keys ?? [] };
  return jwksCache.keys;
}
const b64url = (s: string) => Buffer.from(s, "base64url");

export type RenderClaims = { runId: string; sha: string };
export async function verifyRenderToken(
  request: Request,
  now = Date.now(),
  workflow: RegExp = WORKFLOW_REF,
): Promise<RenderClaims> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const parts = token.split(".");
  if (parts.length !== 3) throw new StudioError("UNAUTHENTICATED");
  let head: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    head = JSON.parse(b64url(parts[0]).toString("utf8"));
    claims = JSON.parse(b64url(parts[1]).toString("utf8"));
  } catch {
    throw new StudioError("UNAUTHENTICATED");
  }
  if (head.alg !== "RS256" || !head.kid)
    throw new StudioError("UNAUTHENTICATED");
  let jwk = (await signingKeys()).find((k) => k.kid === head.kid);
  if (!jwk) jwk = (await signingKeys(true)).find((k) => k.kid === head.kid);
  if (!jwk) throw new StudioError("UNAUTHENTICATED");
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64url(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  const seconds = now / 1000;
  const ok =
    valid &&
    claims.iss === ISSUER &&
    claims.aud === RENDER_AUDIENCE &&
    typeof claims.exp === "number" &&
    claims.exp > seconds &&
    typeof claims.nbf === "number" &&
    claims.nbf <= seconds + 60 &&
    String(claims.repository).toLowerCase() === REPOSITORY &&
    claims.ref === "refs/heads/main" &&
    workflow.test(String(claims.job_workflow_ref ?? claims.workflow_ref));
  if (!ok) throw new StudioError("UNAUTHENTICATED");
  return { runId: String(claims.run_id ?? ""), sha: String(claims.sha ?? "") };
}

/** The daily metrics workflow (metrics.yml) may only call the metrics sync. */
export const METRICS_WORKFLOW = workflowRef("metrics.yml");
