import { expect, it } from "vitest";
import { createInferenceCheck } from "../supabase/functions/instatoon-phase1/inference-check";
import { createProductionProvider } from "../supabase/functions/instatoon-phase1/production";

for (const factory of [createInferenceCheck, createProductionProvider]) {
  it(`${factory.name} uses only the explicitly supplied common secret reference`, async () => {
    const reads: string[] = [],
      requests: { url: string; authorization: string | null }[] = [];
    const run = factory({
      serviceKey: "TEST-SERVICE",
      getSecret: (name) => {
        reads.push(name);
        return name === "NVIDIA_AI_API_KEY"
          ? "TEST-NVIDIA-CREDENTIAL"
          : undefined;
      },
      fetcher: async (url, init) => {
        requests.push({
          url: String(url),
          authorization: new Headers(init?.headers).get("authorization"),
        });
        return String(url).includes("/rest/v1/")
          ? Response.json([
              {
                model_id: "synthetic/model",
                purpose: "script",
                verified_free: true,
                config: { secret_name: "Incorrect Old Label" },
              },
            ])
          : Response.json({ choices: [{ message: { content: "OK" } }] });
      },
    });
    const result = await run({ action: "test" });
    expect(reads).toEqual(["NVIDIA_AI_API_KEY"]);
    expect(requests[1].authorization).toBe("Bearer TEST-NVIDIA-CREDENTIAL");
    expect(result).toMatchObject({
      paidFallback: false,
      results: [{ secretName: "NVIDIA_AI_API_KEY", inferenceVerified: true }],
    });
    expect(JSON.stringify(result)).not.toContain("TEST-NVIDIA-CREDENTIAL");
  });
  it(`${factory.name} does not substitute another key when the common secret is missing`, async () => {
    const reads: string[] = [],
      urls: string[] = [];
    const run = factory({
      serviceKey: "TEST-SERVICE",
      getSecret: (name) => {
        reads.push(name);
        return undefined;
      },
      fetcher: async (url) => {
        urls.push(String(url));
        return Response.json([
          {
            model_id: "synthetic/model",
            purpose: "script",
            verified_free: true,
            config: { secret_name: "Old Label" },
          },
        ]);
      },
    });
    const result = await run({ action: "test" });
    expect(reads).toEqual(["NVIDIA_AI_API_KEY"]);
    expect(urls).toHaveLength(1);
    expect(result).toMatchObject({
      results: [{ status: "missing_secret", inferenceVerified: false }],
    });
  });
}
it("does not count an empty HTTP 200 reply as successful inference", async () => {
  const run = createInferenceCheck({
    serviceKey: "TEST",
    getSecret: () => "TEST-CREDENTIAL",
    fetcher: async (url) =>
      String(url).includes("/rest/v1/")
        ? Response.json([
            {
              model_id: "synthetic/model",
              purpose: "text",
              verified_free: true,
              config: {},
            },
          ])
        : Response.json({
            choices: [{ finish_reason: "length", message: { content: "" } }],
          }),
  });
  expect(await run({ action: "test" })).toMatchObject({
    results: [
      { inferenceVerified: false, status: "token_limit", httpStatus: 200 },
    ],
  });
});
for (const factory of [createInferenceCheck, createProductionProvider]) {
  it(`${factory.name} blocks unverified or paid models before any provider call`, async () => {
    const reads: string[] = [],
      urls: string[] = [];
    const run = factory({
      serviceKey: "TEST",
      getSecret: (name) => {
        reads.push(name);
        return "TEST-CREDENTIAL";
      },
      fetcher: async (url) => {
        urls.push(String(url));
        return Response.json([
          {
            model_id: "synthetic/unknown",
            purpose: "script",
            verified_free: false,
            config: {},
          },
          { model_id: "synthetic/unset", purpose: "text", config: {} },
        ]);
      },
    });
    const result = await run({ action: "test" });
    expect(urls).toHaveLength(1);
    expect(reads).toEqual([]);
    expect(result).toMatchObject({
      results: [
        { status: "free_model_not_verified", inferenceVerified: false },
        { status: "free_model_not_verified", inferenceVerified: false },
      ],
    });
  });
}
