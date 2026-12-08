import { z } from "zod";
import { rightsBlockers } from "../../domain/gates";
import { renderManifestSchema } from "../../domain/manifest";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const https = z.url().refine((s) => {
  const u = new URL(s);
  return u.protocol === "https:" && !u.username && !u.password;
});
const file = z.object({ path: z.string().min(1), sha256: hash }).strict();
const grant = z
  .object({
    id: z.uuid(),
    version: z.number().int().positive(),
    evidenceHash: hash,
    state: z.enum(["pending", "verified", "rejected", "expired", "revoked"]),
    commercialAllowed: z.boolean(),
    editAllowed: z.boolean(),
    redistributionAllowed: z.boolean(),
    platforms: z.array(z.enum(["instagram", "youtube"])),
    territories: z.array(z.string()),
    expiresAt: z.iso.datetime().nullable(),
    evidence: file,
    reviewer: z.string().min(1),
  })
  .strict()
  .refine(
    (r) => r.evidenceHash === r.evidence.sha256,
    "Evidence hash mismatch",
  );
export const reelSchema = z
  .object({
    schemaVersion: z.literal(1),
    workspaceId: z.uuid(),
    channelId: z.uuid(),
    revisionOf: hash.optional(),
    concept: z.enum(["shopping", "commentary"]).default("shopping"),
    editorial: z
      .object({
        thesis: z.string().min(20).max(2000),
        facts: z
          .array(
            z.object({ text: z.string().min(1), evidenceUrl: https }).strict(),
          )
          .min(1),
        originalContribution: z.string().min(20).max(2000),
      })
      .strict()
      .optional(),
    product: z
      .object({
        id: z.string().min(1),
        url: https,
        affiliateUrl: https,
        facts: z
          .array(
            z.object({ text: z.string().min(1), evidenceUrl: https }).strict(),
          )
          .min(1),
      })
      .strict()
      .optional(),
    source: z
      .object({
        file,
        url: https,
        productId: z.string().min(1).optional(),
        match: z
          .object({
            verified: z.boolean(),
            reviewer: z.string().min(1),
            evidence: file,
          })
          .strict()
          .optional(),
        rights: grant,
      })
      .strict(),
    narration: z
      .object({ file, transcript: z.string().min(1), rights: grant })
      .strict(),
    brand: z.string().min(1).max(24),
    title: z.string().min(1).max(42),
    disclosure: z.string().max(160),
    timeline: renderManifestSchema,
  })
  .strict()
  .superRefine((m, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    if (m.timeline.durationMs > 30000) fail("DURATION_OVER_30_SECONDS");
    if (m.concept === "shopping") {
      if (
        !m.product ||
        m.source.productId !== m.product.id ||
        !m.source.match?.verified
      )
        fail("PRODUCT_MATCH_NOT_VERIFIED");
      if (
        m.disclosure !==
        "광고 · 제휴 링크를 통한 구매 시 수수료를 받을 수 있습니다"
      )
        fail("AFFILIATE_DISCLOSURE_REQUIRED");
      if (m.timeline.template !== "product-discovery")
        fail("TEMPLATE_CONCEPT_MISMATCH");
    } else {
      if (!m.editorial) fail("ORIGINAL_COMMENTARY_REQUIRED");
      if (m.product || m.source.productId || m.source.match)
        fail("COMMENTARY_PRODUCT_FIELDS_NOT_ALLOWED");
      if (m.timeline.template !== "educational-explainer")
        fail("TEMPLATE_CONCEPT_MISMATCH");
    }
    if (
      m.timeline.clips.some(
        (c) => c.rightsRecordId !== m.source.rights.id || c.speed !== 1,
      )
    )
      fail("SOURCE_RIGHTS_OR_SPEED_INVALID");
    if (new Set(m.timeline.clips.map((c) => c.assetId)).size !== 1)
      fail("MVP_SINGLE_SOURCE_REQUIRED");
    for (const code of rightsBlockers(
      [m.source.rights, m.narration.rights],
      "instagram",
      "KR",
      new Date(),
    ))
      fail(code);
    for (const text of [
      m.brand,
      m.title,
      m.disclosure,
      ...m.timeline.captions.map((c) => c.text),
    ]) {
      if (/[{}\\\r\n]/.test(text)) fail("UNSAFE_SUBTITLE_TEXT");
    }
  });
export type Reel = z.infer<typeof reelSchema>;
