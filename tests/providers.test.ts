import { describe, expect, it, vi } from "vitest";
import {
  type ProviderAdapter,
  providerReadiness,
  runAdapter,
} from "../src/server/providers/contracts";

function adapter(
  overrides: Partial<ProviderAdapter<string, string>> = {},
): ProviderAdapter<string, string> {
  return {
    id: "local-test",
    model: "test-model",
    capability: "llm",
    license: { state: "verified", evidence: "fixture-license-only" },
    healthcheck: async () => ({ configured: true, mode: "fixture" }),
    estimate: async () => ({
      amountMinor: 0,
      currency: "KRW",
      pricingVersion: "test-only",
    }),
    run: vi.fn(async () => ({
      output: "test-only",
      usage: {},
      provenance: { model: "test-model", version: "fixture" },
    })),
    ...overrides,
  };
}
describe("replaceable adapters", () => {
  it("all real providers are explicitly unverified or unimplemented", () => {
    expect(
      providerReadiness().every((p) =>
        ["unconfigured", "planned", "disabled"].includes(p.state),
      ),
    ).toBe(true);
    expect(providerReadiness().map((p) => p.id)).not.toContain("facebook");
  });
  it("unconfigured provider never runs", async () => {
    const a = adapter({
      healthcheck: async () => ({ configured: false, mode: "remote" }),
    });
    await expect(
      runAdapter(a, "test", new AbortController().signal),
    ).rejects.toThrow("PROVIDER_NOT_CONFIGURED");
    expect(a.run).not.toHaveBeenCalled();
  });
  it("unknown cost and unverified licenses stop before inference", async () => {
    const a = adapter({
      estimate: async () => ({
        amountMinor: null,
        currency: "KRW",
        pricingVersion: null,
      }),
    });
    await expect(
      runAdapter(a, "test", new AbortController().signal),
    ).rejects.toThrow("COST_UNKNOWN");
    expect(a.run).not.toHaveBeenCalled();
    const b = adapter({ license: { state: "unverified", evidence: null } });
    await expect(
      runAdapter(b, "test", new AbortController().signal),
    ).rejects.toThrow("PROVIDER_LICENSE_UNVERIFIED");
    expect(b.run).not.toHaveBeenCalled();
  });
  it("even an otherwise configured publishing adapter cannot run in Phase 0", async () => {
    const a = adapter({ capability: "publish" });
    await expect(
      runAdapter(a, "test", new AbortController().signal),
    ).rejects.toThrow("PUBLICATION_UNAVAILABLE_PHASE_0");
    expect(a.run).not.toHaveBeenCalled();
  });
  it("local test adapters share a stable interchangeable contract", async () => {
    const result = await runAdapter(
      adapter(),
      "test",
      new AbortController().signal,
    );
    expect(result.provenance.version).toBe("fixture");
    expect(result.output).toBe("test-only");
  });
  it("fixture adapters cannot execute in a real process", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      await expect(
        runAdapter(adapter(), "test", new AbortController().signal),
      ).rejects.toThrow("FIXTURE_PROVIDER_FORBIDDEN");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
