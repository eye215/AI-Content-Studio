import { describe, expect, it } from "vitest";
import {
  costBlockers,
  type PublicationCheck,
  publicationBlockers,
  type RightsGrant,
  rightsBlockers,
} from "../src/domain/gates";
import {
  type ApprovalManifest,
  manifestHash,
  renderManifestSchema,
} from "../src/domain/manifest";
import { readConfig } from "../src/server/config";
import { publicError, redact } from "../src/server/errors";

const uuid = "11111111-1111-4111-8111-111111111111";
const rights: RightsGrant = {
  id: uuid,
  version: 1,
  evidenceHash: "a".repeat(64),
  state: "verified",
  commercialAllowed: true,
  editAllowed: true,
  redistributionAllowed: true,
  platforms: ["instagram"],
  territories: ["worldwide"],
  expiresAt: null,
};
const manifest: ApprovalManifest = {
  renderId: uuid,
  renderSha256: "b".repeat(64),
  channelAccountId: uuid,
  externalAccountId: "fixture-account",
  provider: "instagram",
  caption: "승인된 문구",
  disclosure: "광고 아님",
  privacy: "public",
  rights: [{ id: uuid, version: 1, evidenceHash: "a".repeat(64) }],
  policyHash: "c".repeat(64),
};
const good = (): PublicationCheck => ({
  manifest: structuredClone(manifest),
  approvedHash: manifestHash(manifest),
  approvalRevoked: false,
  account: {
    provider: "instagram",
    externalId: "fixture-account",
    status: "connected",
    identityConfirmed: true,
    expiresAt: null,
  },
  rights: [structuredClone(rights)],
  enabled: true,
  paused: false,
  qcPassed: true,
  existingStatus: null,
  estimateMinor: 0,
  remainingMinor: 0,
  territory: "KR",
  now: new Date("2026-01-01T00:00:00Z"),
});

describe("fail-closed foundation contracts (no external API calls)", () => {
  it("zero budget permits only a known zero estimate", () => {
    expect(costBlockers(0)).toEqual([]);
    expect(costBlockers(null)).toContain("COST_UNKNOWN");
    expect(costBlockers(1)).toContain("BUDGET_EXCEEDED");
    expect(costBlockers(1, 100)).toContain("PAID_CALLS_DISABLED");
    expect(costBlockers(Number.NaN)).toContain("COST_UNKNOWN");
  });
  it("environment flags cannot unlock publication or paid execution in Phase 0", () => {
    const config = readConfig({
      STUDIO_PUBLISH_ENABLED: "true",
      STUDIO_PAID_CALLS_ENABLED: "true",
    });
    expect(config.publicationAvailable).toBe(false);
    expect(config.paidCallsEnabled).toBe(false);
    expect(config.facebookAvailable).toBe(false);
    expect(() =>
      readConfig({ STUDIO_MONTHLY_BUDGET_MINOR: "not-a-number" }),
    ).toThrow("INVALID_SERVER_CONFIGURATION");
    expect(() =>
      readConfig({ STUDIO_DEPLOYMENT: "hosted", STUDIO_DATABASE: "pglite" }),
    ).toThrow("HOSTED_DEPLOYMENT_REQUIRES_POSTGRES");
  });
  it("accepts an internally consistent preflight without claiming a post occurred", () => {
    expect(publicationBlockers(good())).toEqual([]);
  });
  it.each([
    "renderSha256",
    "caption",
    "externalAccountId",
    "disclosure",
    "privacy",
  ] as const)("editing approved %s invalidates approval", (key) => {
    const check = good();
    if (key === "renderSha256") check.manifest[key] = "d".repeat(64);
    else if (key === "privacy") check.manifest[key] = "private";
    else check.manifest[key] = "changed";
    expect(publicationBlockers(check)).toContain("APPROVAL_INVALID");
  });
  it("wrong target account and expired authorization block publication", () => {
    const check = good();
    check.account.externalId = "different-account";
    check.account.expiresAt = "2025-12-31T23:59:59Z";
    expect(publicationBlockers(check)).toEqual(
      expect.arrayContaining(["ACCOUNT_MISMATCH", "AUTH_EXPIRED"]),
    );
  });
  it("rights scope, target, expiry and revocation are independently checked", () => {
    const grant = {
      ...rights,
      editAllowed: false,
      platforms: [],
      expiresAt: "2025-01-01",
      state: "revoked" as const,
    };
    expect(
      rightsBlockers([grant], "instagram", "KR", new Date("2026-01-01")),
    ).toEqual(
      expect.arrayContaining([
        "RIGHTS_SCOPE_INCOMPLETE",
        "RIGHTS_NOT_VERIFIED",
        "RIGHTS_TARGET_NOT_ALLOWED",
        "RIGHTS_EXPIRED",
      ]),
    );
    expect(rightsBlockers([], "youtube", "KR", new Date())).toEqual([
      "RIGHTS_MISSING",
    ]);
  });
  it("license revision differs from the approved evidence", () => {
    const check = good();
    check.rights[0].version = 2;
    expect(publicationBlockers(check)).toContain("APPROVED_RIGHTS_CHANGED");
  });
  it("pause, no approval, QC failure and disabled publication all block", () => {
    const check = good();
    check.paused = true;
    check.approvedHash = null;
    check.qcPassed = false;
    check.enabled = false;
    expect(publicationBlockers(check)).toEqual(
      expect.arrayContaining([
        "PUBLICATION_PAUSED",
        "APPROVAL_INVALID",
        "QC_NOT_PASSED",
        "PUBLICATION_DISABLED",
      ]),
    );
  });
  it("an unknown remote outcome must reconcile; a known publication must not repeat", () => {
    const check = good();
    check.existingStatus = "unknown";
    expect(publicationBlockers(check)).toContain("RECONCILIATION_REQUIRED");
    check.existingStatus = "published";
    expect(publicationBlockers(check)).toContain("DUPLICATE_PUBLICATION");
  });
  it("public errors cannot leak raw upstream tokens or private identifiers", () => {
    const secret = ["sensitive", "credential"].join("-");
    const safe = publicError(new Error(`upstream response: ${secret}`));
    expect(safe).toEqual({ code: "INTERNAL_ERROR", retryable: false });
    const audit = redact({
      access_token: secret,
      nested: { apiKey: secret, email: "person@example.invalid" },
      url: `https://example.invalid?access_token=${secret}`,
      text: "person@example.invalid",
    });
    expect(JSON.stringify(audit)).not.toContain(secret);
    expect(JSON.stringify(audit)).not.toContain("person@");
  });
});

describe("render manifest validation", () => {
  const valid = () => ({
    schemaVersion: 1,
    contentVersionId: uuid,
    width: 1080,
    height: 1920,
    fps: 30,
    durationMs: 15000,
    template: "product-discovery",
    clips: [
      {
        assetId: uuid,
        rightsRecordId: uuid,
        inMs: 0,
        outMs: 15000,
        sourceDurationMs: 15000,
        kind: "real-footage",
      },
    ],
    narrationAssetId: uuid,
    captions: [{ startMs: 0, endMs: 15000, text: "실제 영상 검증" }],
  });
  it("accepts a real-asset-only, timed 9:16 manifest", () => {
    expect(renderManifestSchema.safeParse(valid()).success).toBe(true);
  });
  it("rejects source overrun, arbitrary URLs and timeline gaps", () => {
    const clip = valid();
    clip.clips[0].outMs = 18000;
    expect(renderManifestSchema.safeParse(clip).success).toBe(false);
    expect(
      renderManifestSchema.safeParse({
        ...valid(),
        sourceUrl: "https://example.invalid/movie.mp4",
      }).success,
    ).toBe(false);
    const gap = valid();
    gap.clips[0].outMs = 14000;
    expect(renderManifestSchema.safeParse(gap).success).toBe(false);
  });
  it("rejects long captions, overlaps and out-of-range timing", () => {
    const long = valid();
    long.captions[0].text = "가".repeat(43);
    expect(renderManifestSchema.safeParse(long).success).toBe(false);
    const overlap = valid();
    overlap.captions.push({ startMs: 1000, endMs: 16000, text: "겹침" });
    expect(renderManifestSchema.safeParse(overlap).success).toBe(false);
  });
});
