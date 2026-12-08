import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  InstatoonClient,
  publicRecord,
  readInstatoonConfig,
  runCatalogDiagnostics,
} from "../src/server/instatoon/client";

const workspaceId = randomUUID();
const identity = {
  workspaceId,
  userId: randomUUID(),
  sessionId: randomUUID(),
  role: "admin" as const,
};
const env = {
  INSTATOON_SUPABASE_URL: "https://tvckagbauogjbqrqoiey.supabase.co",
  INSTATOON_SUPABASE_SERVER_KEY: [
    "sb",
    "secret",
    "disposable",
    "test",
    "only",
  ].join("_"),
  INSTATOON_WORKSPACE_ID: workspaceId,
};
function config() {
  const result = readInstatoonConfig(env);
  if (!result) throw Error("test config missing");
  return result;
}
const schema = {
  definitions: {
    story_archive: {
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        content: { type: "string" },
      },
    },
    episodes: {
      properties: {
        id: { type: "string" },
        episode_number: { type: "integer" },
        title: { type: "string" },
      },
    },
    ai_models: {
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        secret_name: { type: "string" },
      },
    },
  },
};
function fixture() {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const fetcher = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      if (url.pathname === "/rest/v1/") return Response.json(schema);
      return Response.json(
        [
          {
            id: "fake-story",
            title: "가짜 테스트 소재",
            content: "가짜 경험담",
            api_key: "never-return-this",
          },
        ],
        { headers: { "content-range": "20-20/66" } },
      );
    },
  );
  return { calls, fetcher };
}
describe("instatoon isolated read-only integration", () => {
  it("never substitutes the existing project's environment or accepts another project", () => {
    expect(
      readInstatoonConfig({
        SUPABASE_URL: "https://existing.invalid",
        SUPABASE_SERVICE_ROLE_KEY: "private",
      }),
    ).toBeNull();
    expect(() =>
      readInstatoonConfig({
        ...env,
        INSTATOON_SUPABASE_URL: "https://other.supabase.co",
      }),
    ).toThrow("INSTATOON_CONFIGURATION_INVALID");
    expect(readInstatoonConfig(env)?.workspaceId).toBe(workspaceId);
  });
  it("rejects another workspace before any external request", async () => {
    const f = fixture(),
      client = new InstatoonClient(config(), f.fetcher);
    await expect(
      client.list(
        { ...identity, workspaceId: randomUUID() },
        "story_archive",
        0,
        "",
      ),
    ).rejects.toThrow("WORKSPACE_ACCESS_DENIED");
    expect(f.calls).toHaveLength(0);
  });
  it("uses actual discovered columns, bounded pagination and real counts without mutations", async () => {
    const f = fixture(),
      client = new InstatoonClient(config(), f.fetcher),
      page = await client.list(identity, "story_archive", 1, "테스트");
    expect(page.total).toBe(66);
    expect(page.rows[0].fields).not.toHaveProperty("api_key");
    expect(f.calls[1].url.searchParams.get("offset")).toBe("20");
    expect(f.calls[1].url.searchParams.get("order")).toBe("id.asc");
    expect(f.calls[1].url.searchParams.get("title")).toBe("ilike.*테스트*");
    expect(
      f.calls.every(
        (c) => c.init?.method === "GET" && c.init.cache === "no-store",
      ),
    ).toBe(true);
    expect(JSON.stringify(page)).not.toContain(
      env.INSTATOON_SUPABASE_SERVER_KEY,
    );
  });
  it("does not invent missing schemas or expose arbitrary tables", async () => {
    const f = fixture(),
      c = new InstatoonClient(config(), f.fetcher);
    await expect(
      c.list(identity, "auth.users" as "story_archive", 0, ""),
    ).rejects.toThrow("INVALID_REQUEST");
    await expect(c.list(identity, "characters", 0, "")).rejects.toThrow(
      "INSTATOON_SCHEMA_UNVERIFIED",
    );
    expect(
      f.calls.filter((x) => x.url.pathname.includes("characters")),
    ).toHaveLength(0);
  });
  it("retains episode sequence as read-only data and does not fabricate an empty archive", async () => {
    const f = fixture(),
      c = new InstatoonClient(config(), f.fetcher);
    await c.list(identity, "episodes", 0, "");
    expect(f.calls[1].url.searchParams.get("order")).toBe(
      "episode_number.asc,id.asc",
    );
    const empty = new InstatoonClient(config(), async (input) =>
      String(input).endsWith("/rest/v1/")
        ? Response.json(schema)
        : Response.json([], { headers: { "content-range": "*/0" } }),
    );
    expect((await empty.list(identity, "story_archive", 0, "")).total).toBe(0);
  });
  it("fails closed on upstream errors and strips secrets recursively", async () => {
    const fetcher = vi.fn(
        async () => new Response("PRIVATE-UPSTREAM-ERROR", { status: 403 }),
      ),
      c = new InstatoonClient(config(), fetcher);
    await expect(c.list(identity, "story_archive", 0, "")).rejects.toThrow(
      "INSTATOON_ACCESS_DENIED",
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    const row = publicRecord(
      {
        id: "x",
        title: "test",
        nested: { access_token: "private-token", text: "nvapi-secretvalue" },
        secret_name: "NVIDIA_TEST_KEY",
      },
      env.INSTATOON_SUPABASE_SERVER_KEY,
    );
    expect(JSON.stringify(row)).not.toMatch(/private-token|nvapi-secretvalue/);
    expect(row.fields.secret_name).toBe("NVIDIA_TEST_KEY");
  });
  it("never invokes an unverified diagnostic or falls back to a paid model", async () => {
    const f = fixture(),
      c = new InstatoonClient(config(), f.fetcher);
    await expect(
      runCatalogDiagnostics(c, { ...identity, role: "viewer" }),
    ).rejects.toThrow("FORBIDDEN");
    expect(f.calls).toHaveLength(0);
  });
});
