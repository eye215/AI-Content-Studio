import { z } from "zod";
import { StudioError } from "../errors";

const accountSchema = z.object({
  success: z.literal(true),
  plan: z.string(),
  auto_upgrade_enabled: z.boolean(),
  api_usage: z.object({
    remaining: z.number().int().nonnegative(),
    limit: z.number().int().nonnegative(),
    used: z.number().int().nonnegative(),
    unlimited: z.literal(false),
  }),
});
const profilesSchema = z.object({
  success: z.literal(true),
  profiles: z.array(
    z.object({
      username: z.string(),
      blocked: z.boolean(),
      social_accounts: z.object({ instagram: z.unknown().optional() }),
    }),
  ),
});
const instagramSchema = z.object({
  username: z.string().min(1).optional(),
  handle: z.string(),
  reauth_required: z.boolean(),
});
export function inspectUploadPost(
  account: unknown,
  profiles: unknown,
  target = { profile: "default", handle: "balgyeon_zip", externalId: "" },
) {
  const a = accountSchema.safeParse(account);
  const p = profilesSchema.safeParse(profiles);
  const blockers: string[] = [];
  if (!a.success) blockers.push("QUOTA_UNVERIFIED");
  else {
    if (a.data.plan.toLowerCase() !== "default")
      blockers.push("FREE_PLAN_NOT_VERIFIED");
    if (a.data.auto_upgrade_enabled) blockers.push("AUTO_UPGRADE_ENABLED");
    if (a.data.api_usage.remaining < 1) blockers.push("FREE_QUOTA_EXHAUSTED");
    if (
      a.data.api_usage.remaining + a.data.api_usage.used !==
      a.data.api_usage.limit
    )
      blockers.push("QUOTA_INCONSISTENT");
  }
  const profile = p.success
    ? p.data.profiles.find((p) => p.username === target.profile)
    : undefined;
  if (!profile || profile.blocked) blockers.push("PROFILE_UNAVAILABLE");
  const ig = instagramSchema.safeParse(profile?.social_accounts.instagram);
  if (!ig.success || ig.data.reauth_required)
    blockers.push("INSTAGRAM_NOT_CONNECTED");
  if (
    ig.success &&
    ig.data.handle.replace(/^@/, "") !== target.handle.replace(/^@/, "")
  )
    blockers.push("ACCOUNT_MISMATCH");
  if (!target.externalId || !ig.success || !ig.data.username)
    blockers.push("STABLE_ACCOUNT_ID_UNVERIFIED");
  else if (ig.data.username !== target.externalId)
    blockers.push("ACCOUNT_MISMATCH");
  return {
    checkedAt: new Date().toISOString(),
    provider: "instagram",
    profile: target.profile,
    handle: target.handle,
    remaining: a.success ? a.data.api_usage.remaining : null,
    blockers: [...new Set(blockers)],
    publication: "blocked",
  };
}
/** Read-only runtime check. No POST, billing mutation, upload, fallback platform, or retries. */
export async function uploadPostPreflight(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  const key = env.UPLOAD_POST_API_KEY;
  if (!key) throw new StudioError("UPLOAD_POST_CREDENTIALS_MISSING");
  const get = async (path: string) => {
    try {
      const response = await fetch(
        `https://api.upload-post.com/api/uploadposts/${path}`,
        {
          headers: { Authorization: `Apikey ${key}` },
          signal: AbortSignal.timeout(15000),
          redirect: "error",
          cache: "no-store",
        },
      );
      if (!response.ok)
        throw new StudioError(
          response.status === 401
            ? "UPLOAD_POST_AUTH_FAILED"
            : "UPLOAD_POST_UNAVAILABLE",
        );
      return await response.json();
    } catch (e) {
      if (e instanceof StudioError) throw e;
      throw new StudioError("UPLOAD_POST_UNAVAILABLE");
    }
  };
  const [account, profiles] = await Promise.all([get("me"), get("users")]);
  return inspectUploadPost(account, profiles, {
    profile: env.UPLOAD_POST_PROFILE ?? "default",
    handle: env.UPLOAD_POST_INSTAGRAM_HANDLE ?? "balgyeon_zip",
    externalId: env.UPLOAD_POST_INSTAGRAM_ID ?? "",
  });
}
