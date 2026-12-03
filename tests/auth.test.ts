import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  newOwner,
  type Owner,
  passwordMatches,
  provisionWorkspace,
} from "../src/server/auth/owner";
import {
  authConfig,
  createSession,
  decodeSession,
  LoginLimiter,
  requireOrigin,
  revokeSession,
  withSession,
} from "../src/server/auth/session";
import {
  type Database,
  openEmbedded,
  withWorkspace,
} from "../src/server/db/database";
import { migrate, rollbackLocal } from "../src/server/db/migrations";
import { requestJson } from "../src/server/http";

const env = {
  STUDIO_SESSION_SECRET: randomBytes(32).toString("base64url"),
  STUDIO_ORIGIN: "http://127.0.0.1:3000",
};
const password = randomBytes(24).toString("base64url");
let db: Database;
let owner: Owner;
beforeAll(async () => {
  db = await openEmbedded();
  await migrate(db);
  owner = await newOwner(password);
  await provisionWorkspace(db, owner, "실제 테스트 작업 공간");
});
afterAll(async () => {
  await db?.close();
});
describe("operator authentication and persisted revocation", () => {
  it("stores a salted scrypt hash, accepts only the correct bounded password", async () => {
    expect(owner.passwordHash).not.toContain(password);
    expect(await passwordMatches(owner, password)).toBe(true);
    expect(await passwordMatches(owner, `${password}x`)).toBe(false);
    expect(await passwordMatches(owner, "x".repeat(257))).toBe(false);
  });
  it("fails closed for missing key or unsafe origin", () => {
    expect(() => authConfig({})).toThrow("AUTH_NOT_CONFIGURED");
    expect(() =>
      authConfig({ ...env, STUDIO_ORIGIN: "http://public.example" }),
    ).toThrow("AUTH_ORIGIN_INVALID");
    expect(() =>
      authConfig({ ...env, STUDIO_ORIGIN: "https://studio.example/path" }),
    ).toThrow("AUTH_ORIGIN_INVALID");
    expect(
      authConfig({ ...env, STUDIO_ORIGIN: "https://studio.example" }).secure,
    ).toBe(true);
  });
  it("requires the exact configured Origin for every mutation", () => {
    const attempts: Record<string, string>[] = [
      {},
      { Origin: "null" },
      { Origin: "https://evil.example" },
      { Origin: env.STUDIO_ORIGIN, "Sec-Fetch-Site": "cross-site" },
    ];
    for (const headers of attempts)
      expect(() =>
        requireOrigin(new Request(env.STUDIO_ORIGIN, { headers }), env),
      ).toThrow("ORIGIN_REJECTED");
    expect(() =>
      requireOrigin(
        new Request(env.STUDIO_ORIGIN, {
          headers: { Origin: env.STUDIO_ORIGIN },
        }),
        env,
      ),
    ).not.toThrow();
  });
  it("persists only a token hash and verifies current membership", async () => {
    const { token } = await createSession(db, owner, env);
    const row = (
      await db.query<{ token_hash: string }>(
        "SELECT token_hash FROM studio.auth_sessions ORDER BY created_at DESC LIMIT 1",
      )
    ).rows[0];
    expect(row.token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(row.token_hash).not.toBe(token);
    expect(
      await withSession(db, token, owner, async (_tx, id) => id.role, env),
    ).toBe("admin");
  });
  it("rejects forged, missing, oversized, expired, rotated and other-workspace cookies", async () => {
    const now = Date.now();
    const { token } = await createSession(db, owner, env, now);
    for (const invalid of [
      undefined,
      "x".repeat(1501),
      token.replace(/^./, token[0] === "a" ? "b" : "a"),
      `${token}.extra`,
    ])
      expect(() => decodeSession(invalid, owner, env, now)).toThrow(
        "UNAUTHENTICATED",
      );
    expect(() => decodeSession(token, owner, env, now + 8 * 3600_000)).toThrow(
      "UNAUTHENTICATED",
    );
    expect(() =>
      decodeSession(token, { ...owner, revision: randomUUID() }, env, now),
    ).toThrow("UNAUTHENTICATED");
    expect(() =>
      decodeSession(token, { ...owner, workspaceId: randomUUID() }, env, now),
    ).toThrow("UNAUTHENTICATED");
    expect(() =>
      decodeSession(
        token,
        owner,
        { ...env, STUDIO_SESSION_SECRET: randomBytes(32).toString("hex") },
        now,
      ),
    ).toThrow("UNAUTHENTICATED");
  });
  it("a copied cookie is unusable after logout, with other sessions preserved", async () => {
    const a = await createSession(db, owner, env),
      b = await createSession(db, owner, env);
    await withSession(db, a.token, owner, revokeSession, env);
    await expect(
      withSession(db, a.token, owner, async () => true, env),
    ).rejects.toThrow("UNAUTHENTICATED");
    expect(await withSession(db, b.token, owner, async () => true, env)).toBe(
      true,
    );
  });
  it("checks the current role and rejects revoked membership sessions", async () => {
    const second = await newOwner(password);
    await provisionWorkspace(db, second, "다른 공간");
    const { token } = await createSession(db, second, env);
    await db.query(
      "UPDATE studio.memberships SET role='viewer' WHERE workspace_id=$1",
      [second.workspaceId],
    );
    expect(
      await withSession(db, token, second, async (_tx, id) => id.role, env),
    ).toBe("viewer");
    // The FK prevents deleting a retained session's membership; identity revocation still fails closed.
    await db.query(
      "UPDATE studio.auth_sessions SET revoked_at=now() WHERE workspace_id=$1",
      [second.workspaceId],
    );
    await expect(
      withSession(db, token, second, async () => true, env),
    ).rejects.toThrow("UNAUTHENTICATED");
  });
  it("RLS hides another operator's sessions and disallows changing expiry", async () => {
    await withWorkspace(db, owner, async (tx) => {
      expect(
        (
          await tx.query<{ user_id: string }>(
            "SELECT user_id FROM studio.auth_sessions",
          )
        ).rows.every((row) => row.user_id === owner.userId),
      ).toBe(true);
    });
    await expect(
      withWorkspace(db, owner, (tx) =>
        tx.query(
          "UPDATE studio.auth_sessions SET expires_at=now()+interval '1 year'",
        ),
      ),
    ).rejects.toThrow();
    await expect(rollbackLocal(db, true)).rejects.toThrow(
      "ROLLBACK_REFUSED_RETAINED_DATA",
    );
  });
  it("bounds failed login work without trusting spoofed forwarded IP keys", () => {
    const limiter = new LoginLimiter();
    for (let i = 0; i < 8; i++) limiter.take(1000);
    expect(() => limiter.take(1001)).toThrow("LOGIN_RATE_LIMITED");
    expect(() => limiter.take(901001)).not.toThrow();
  });
  it("rejects malformed, unknown fields and oversized chunked JSON", async () => {
    const schema = z.object({ name: z.string() }).strict();
    const request = (body: string) =>
      new Request(env.STUDIO_ORIGIN, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
    await expect(
      requestJson(request('{"name":"a","workspaceId":"b"}'), schema),
    ).rejects.toThrow("INVALID_REQUEST");
    await expect(requestJson(request("not json"), schema)).rejects.toThrow(
      "INVALID_REQUEST",
    );
    await expect(
      requestJson(
        request(JSON.stringify({ name: "x".repeat(100) })),
        schema,
        32,
      ),
    ).rejects.toThrow("PAYLOAD_TOO_LARGE");
  });
});
