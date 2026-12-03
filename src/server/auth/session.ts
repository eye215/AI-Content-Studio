import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import {
  type Database,
  type SqlTransaction,
  type WorkspaceIdentity,
  withWorkspace,
} from "../db/database";
import { StudioError } from "../errors";
import type { Owner } from "./owner";

export const SESSION_COOKIE = "studio_session";
const lifetime = 60 * 60 * 8;
const claimSchema = z
  .object({
    userId: z.uuid(),
    workspaceId: z.uuid(),
    id: z.uuid(),
    revision: z.uuid(),
    expires: z.number().int().positive(),
    nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  })
  .strict();
type Claims = z.infer<typeof claimSchema>;
type AuthEnvironment = Readonly<Record<string, string | undefined>>;
export function authConfig(env: AuthEnvironment = process.env) {
  const secret = env.STUDIO_SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32)
    throw new StudioError("AUTH_NOT_CONFIGURED");
  let origin: URL;
  try {
    origin = new URL(env.STUDIO_ORIGIN ?? "");
  } catch {
    throw new StudioError("AUTH_NOT_CONFIGURED");
  }
  if (
    origin.origin !== env.STUDIO_ORIGIN ||
    origin.username ||
    origin.password ||
    !(
      origin.protocol === "https:" ||
      (origin.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname))
    )
  )
    throw new StudioError("AUTH_ORIGIN_INVALID");
  return {
    secret,
    origin: origin.origin,
    secure: origin.protocol === "https:",
  };
}
export function requireOrigin(
  request: Request,
  env: AuthEnvironment = process.env,
) {
  if (
    request.headers.get("origin") !== authConfig(env).origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    throw new StudioError("ORIGIN_REJECTED");
}
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
function encode(claims: Claims, env: AuthEnvironment) {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${createHmac("sha256", authConfig(env).secret).update(body).digest("base64url")}`;
}
export function decodeSession(
  token: string | undefined,
  owner: Owner,
  env: AuthEnvironment = process.env,
  now = Date.now(),
): Claims {
  if (!token || token.length > 1500) throw new StudioError("UNAUTHENTICATED");
  const [body, signature, extra] = token.split(".");
  if (
    !body ||
    !signature ||
    extra !== undefined ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature)
  )
    throw new StudioError("UNAUTHENTICATED");
  const expected = createHmac("sha256", authConfig(env).secret)
    .update(body)
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "base64url")))
    throw new StudioError("UNAUTHENTICATED");
  let claims: Claims;
  try {
    claims = claimSchema.parse(
      JSON.parse(Buffer.from(body, "base64url").toString("utf8")),
    );
  } catch {
    throw new StudioError("UNAUTHENTICATED");
  }
  if (
    claims.expires <= now ||
    claims.expires > now + lifetime * 1000 ||
    claims.revision !== owner.revision ||
    claims.userId !== owner.userId ||
    claims.workspaceId !== owner.workspaceId
  )
    throw new StudioError("UNAUTHENTICATED");
  return claims;
}
export async function createSession(
  db: Database,
  owner: Owner,
  env: AuthEnvironment = process.env,
  now = Date.now(),
) {
  const claims: Claims = {
    userId: owner.userId,
    workspaceId: owner.workspaceId,
    revision: owner.revision,
    id: randomUUID(),
    nonce: randomBytes(32).toString("base64url"),
    expires: now + lifetime * 1000,
  };
  const token = encode(claims, env);
  await withWorkspace(db, owner, async (tx) => {
    await tx.query(
      "INSERT INTO studio.auth_sessions(id,workspace_id,user_id,token_hash,expires_at) VALUES($1,$2,$3,$4,$5)",
      [
        claims.id,
        owner.workspaceId,
        owner.userId,
        digest(token),
        new Date(claims.expires),
      ],
    );
  });
  return { token, maxAge: lifetime };
}
export type SessionIdentity = WorkspaceIdentity & {
  sessionId: string;
  role: "admin" | "editor" | "viewer";
};
/** The callback shares the transaction that verifies membership and revocation. */
export async function withSession<T>(
  db: Database,
  token: string | undefined,
  owner: Owner,
  fn: (tx: SqlTransaction, identity: SessionIdentity) => Promise<T>,
  env: AuthEnvironment = process.env,
  now = Date.now(),
) {
  const claims = decodeSession(token, owner, env, now);
  return withWorkspace(db, claims, async (tx) => {
    const result = await tx.query<{ role: SessionIdentity["role"] }>(
      `SELECT m.role FROM studio.auth_sessions s
      JOIN studio.memberships m USING(workspace_id,user_id)
      WHERE s.id=$1 AND s.token_hash=$2 AND s.revoked_at IS NULL AND s.expires_at > $3`,
      [claims.id, digest(token as string), new Date(now)],
    );
    const row = result.rows[0];
    if (!row) throw new StudioError("UNAUTHENTICATED");
    return fn(tx, {
      userId: claims.userId,
      workspaceId: claims.workspaceId,
      sessionId: claims.id,
      role: row.role,
    });
  });
}
export function requireWrite(identity: SessionIdentity) {
  if (identity.role === "viewer") throw new StudioError("FORBIDDEN");
}
export async function revokeSession(
  tx: SqlTransaction,
  session: SessionIdentity,
) {
  await tx.query(
    "UPDATE studio.auth_sessions SET revoked_at=now() WHERE id=$1",
    [session.sessionId],
  );
}

/** One operator / one Node process. No forwarded-IP trust or unbounded attacker keys. */
export class LoginLimiter {
  private attempts: number[] = [];
  take(now = Date.now()) {
    this.attempts = this.attempts.filter((time) => time > now - 15 * 60_000);
    if (this.attempts.length >= 8) throw new StudioError("LOGIN_RATE_LIMITED");
    this.attempts.push(now);
  }
}
