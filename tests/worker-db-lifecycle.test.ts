import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ next: 0, ended: [] as number[] }));
vi.mock("pg", () => ({
  Pool: class {
    id = ++state.next;
    async query(sql: string) {
      return {
        rows: sql.includes("pg_roles")
          ? [{ unsafe: false }]
          : [{ poolId: this.id }],
      };
    }
    async end() {
      state.ended.push(this.id);
    }
  },
}));

import { withDatabase } from "../src/server/db/database";

const shared = globalThis as typeof globalThis & {
  __studioDatabase?: Promise<unknown>;
};
beforeEach(() => {
  state.next = 0;
  state.ended = [];
  delete shared.__studioDatabase;
  vi.stubEnv("STUDIO_DATABASE", "postgres");
  vi.stubEnv("STUDIO_DEPLOYMENT", "hosted");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://synthetic:synthetic@example.invalid/test",
  );
});
afterEach(() => {
  delete shared.__studioDatabase;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("uses separate pools for overlapping Worker requests and closes both", async () => {
  vi.stubEnv("STUDIO_RUNTIME", "cloudflare");
  const ids = await Promise.all(
    [1, 2].map(() =>
      withDatabase(
        async (db) =>
          (await db.query<{ poolId: number }>("SELECT synthetic")).rows[0]
            .poolId,
      ),
    ),
  );
  expect(new Set(ids).size).toBe(2);
  expect(state.ended.sort()).toEqual([1, 2]);
});
it("closes a Worker pool even when the request callback fails", async () => {
  vi.stubEnv("STUDIO_RUNTIME", "cloudflare");
  await expect(
    withDatabase(async () => {
      throw Error("synthetic failure");
    }),
  ).rejects.toThrow("synthetic failure");
  expect(state.ended).toEqual([1]);
});
it("preserves the shared Node server pool across requests", async () => {
  vi.stubEnv("STUDIO_RUNTIME", "node");
  const a = await withDatabase(
    async (db) =>
      (await db.query<{ poolId: number }>("SELECT synthetic")).rows[0].poolId,
  );
  const b = await withDatabase(
    async (db) =>
      (await db.query<{ poolId: number }>("SELECT synthetic")).rows[0].poolId,
  );
  expect(a).toBe(b);
  expect(state.ended).toEqual([]);
});

it("detects native Workers when the optional runtime setting is absent", async () => {
  vi.stubEnv("STUDIO_RUNTIME", "");
  vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
  await withDatabase(async () => undefined);
  expect(state.ended).toEqual([1]);
});
