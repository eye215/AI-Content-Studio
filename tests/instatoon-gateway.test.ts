import { createHash, randomBytes } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createGateway } from "../supabase/functions/instatoon-phase1/handler";

const token = randomBytes(32).toString("base64url"),
  tokenHash = createHash("sha256").update(token).digest("hex"),
  serviceKey = "synthetic-server-key-only";
const req = (path: string, method = "GET", credential = token) =>
  new Request("https://gateway.invalid", {
    method: "POST",
    headers: {
      authorization: `Bearer ${credential}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ path, method }),
  });
it("rejects missing and wrong tokens before any upstream request", async () => {
  const f = vi.fn(),
    run = createGateway({ tokenHash, serviceKey, fetcher: f });
  expect((await run(req("/rest/v1/", "GET", ""))).status).toBe(401);
  expect((await run(req("/rest/v1/", "GET", "x".repeat(43)))).status).toBe(403);
  expect(f).not.toHaveBeenCalled();
});
it("only permits the reviewed table projections and metadata reads", async () => {
  const f = vi.fn(
      async (_url: Parameters<typeof fetch>[0], _init?: RequestInit) =>
        Response.json([
          {
            id: "fake",
            api_key: "private",
            config: { secret_name: "Cosmos3 Nano" },
          },
        ]),
    ),
    run = createGateway({ tokenHash, serviceKey, fetcher: f });
  for (const path of [
    "https://evil.invalid",
    "//evil.invalid",
    "/rest/v1/auth.users?select=id&limit=20",
    "/rest/v1/story_archive?select=*,auth.users&limit=20",
    "/storage/v1/object/dahae-assets/x",
    "/rest/v1/story_archive?select=id&limit=99999",
  ]) {
    expect((await run(req(path))).status).toBe(400);
  }
  for (const method of ["PATCH", "DELETE", "PUT", "POST"])
    expect(
      (await run(req("/rest/v1/story_archive?select=id&limit=20", method)))
        .status,
    ).toBe(400);
  expect(f).not.toHaveBeenCalled();
  const r = await run(
    req(
      "/rest/v1/story_archive?select=id,title&limit=20&offset=0&order=id.asc",
    ),
  );
  expect(r.status).toBe(200);
  expect(await r.text()).not.toContain('"private"');
  expect(f).toHaveBeenCalledTimes(1);
});
it("reuses the existing authenticated diagnostics once and labels it as catalog only", async () => {
  const f = vi.fn(
      async (_url: Parameters<typeof fetch>[0], _init?: RequestInit) =>
        Response.json({
          results: Array.from({ length: 8 }, (_, i) => ({
            name: `fake-key-${i}`,
            status: "catalog_accessible",
            http_status: 200,
          })),
        }),
    ),
    run = createGateway({ tokenHash, serviceKey, fetcher: f });
  const r = await run(req("/functions/v1/nvidia-diagnostics", "POST"));
  expect(r.status).toBe(200);
  expect((await r.json()).inferenceVerified).toBe(false);
  expect(
    (await run(req("/functions/v1/nvidia-diagnostics", "POST"))).status,
  ).toBe(429);
  expect(f).toHaveBeenCalledTimes(1);
  expect(f.mock.calls[0][0]).toBe(
    "https://tvckagbauogjbqrqoiey.supabase.co/functions/v1/nvidia-diagnostics",
  );
});
