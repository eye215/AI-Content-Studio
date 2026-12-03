import { createHash } from "node:crypto";
import { z } from "zod";

export const providerSchema = z.enum(["youtube", "instagram"]);
export type Publisher = z.infer<typeof providerSchema>;
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);

export const approvalManifestSchema = z
  .object({
    renderId: z.uuid(),
    renderSha256: sha256,
    channelAccountId: z.uuid(),
    externalAccountId: z.string().min(1),
    provider: providerSchema,
    caption: z.string().max(5000),
    disclosure: z.string(),
    privacy: z.enum(["private", "unlisted", "public"]),
    rights: z
      .array(
        z.object({
          id: z.uuid(),
          version: z.number().int().positive(),
          evidenceHash: sha256,
        }),
      )
      .min(1),
    policyHash: sha256,
  })
  .strict();
export type ApprovalManifest = z.infer<typeof approvalManifestSchema>;

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  return value;
}

export function manifestHash(input: ApprovalManifest) {
  const manifest = approvalManifestSchema.parse(input);
  return createHash("sha256")
    .update(JSON.stringify(canonical(manifest)))
    .digest("hex");
}

export const renderManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    contentVersionId: z.uuid(),
    width: z.literal(1080),
    height: z.literal(1920),
    fps: z.literal(30),
    durationMs: z.number().int().min(15000).max(35000),
    template: z.enum(["product-discovery", "educational-explainer"]),
    clips: z
      .array(
        z
          .object({
            assetId: z.uuid(),
            rightsRecordId: z.uuid(),
            inMs: z.number().int().nonnegative(),
            outMs: z.number().int().positive(),
            sourceDurationMs: z.number().int().positive(),
            speed: z.number().positive().max(4).default(1),
            kind: z.literal("real-footage"),
          })
          .strict()
          .refine(
            (c) => c.outMs > c.inMs && c.outMs <= c.sourceDurationMs,
            "Clip outside source boundaries",
          ),
      )
      .min(1),
    narrationAssetId: z.uuid(),
    captions: z
      .array(
        z
          .object({
            startMs: z.number().int().nonnegative(),
            endMs: z.number().int().positive(),
            text: z.string().min(1).max(42),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    const duration = manifest.clips.reduce(
      (sum, clip) => sum + (clip.outMs - clip.inMs) / clip.speed,
      0,
    );
    if (Math.abs(duration - manifest.durationMs) > 1000 / manifest.fps)
      ctx.addIssue({
        code: "custom",
        message: "Clip duration does not cover timeline",
      });
    let lastEnd = 0;
    for (const cue of manifest.captions) {
      if (
        cue.endMs <= cue.startMs ||
        cue.startMs < lastEnd ||
        cue.endMs > manifest.durationMs
      )
        ctx.addIssue({
          code: "custom",
          message: "Caption timing invalid or overlapping",
        });
      lastEnd = cue.endMs;
    }
  });
export type RenderManifest = z.infer<typeof renderManifestSchema>;
