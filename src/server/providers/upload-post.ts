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
  const { account, profiles } = await uploadPostSnapshot(env);
  return inspectUploadPost(account, profiles, {
    profile: env.UPLOAD_POST_PROFILE ?? "default",
    handle: env.UPLOAD_POST_INSTAGRAM_HANDLE ?? "balgyeon_zip",
    externalId: env.UPLOAD_POST_INSTAGRAM_ID ?? "",
  });
}

export async function uploadPostRequest(
  path: "me" | "users" | "users/generate-jwt",
  body?: unknown,
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  const key = env.UPLOAD_POST_API_KEY;
  if (!key) throw new StudioError("UPLOAD_POST_CREDENTIALS_MISSING");
  try {
    const r = await fetch(
      `https://api.upload-post.com/api/uploadposts/${path}`,
      {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Apikey ${key}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
        redirect: "error",
        cache: "no-store",
      },
    );
    if (!r.ok)
      throw new StudioError(
        r.status === 401
          ? "UPLOAD_POST_AUTH_FAILED"
          : "UPLOAD_POST_UNAVAILABLE",
      );
    return await r.json();
  } catch (e) {
    if (e instanceof StudioError) throw e;
    throw new StudioError("UPLOAD_POST_UNAVAILABLE");
  }
}
export async function uploadPostSnapshot(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  const [account, profiles] = await Promise.all([
    uploadPostRequest("me", undefined, env),
    uploadPostRequest("users", undefined, env),
  ]);
  return { account, profiles };
}
export function destinations(input: unknown) {
  const parsed = profilesSchema.safeParse(input);
  if (!parsed.success) throw new StudioError("UPLOAD_POST_RESPONSE_INVALID");
  return parsed.data.profiles.map((p) => {
    const ig = instagramSchema.safeParse(p.social_accounts.instagram);
    return {
      profile: p.username,
      provider: "instagram" as const,
      handle: ig.success ? ig.data.handle : null,
      externalId: ig.success ? (ig.data.username ?? null) : null,
      connected: ig.success && !ig.data.reauth_required && !p.blocked,
      blocked: p.blocked,
    };
  });
}
export async function connectionLink(profile: string) {
  const response = z
    .object({ success: z.literal(true), access_url: z.url() })
    .safeParse(
      await uploadPostRequest("users/generate-jwt", {
        username: profile,
        preserve_settings: true,
        platforms: ["instagram"],
      }),
    );
  if (!response.success) throw new StudioError("UPLOAD_POST_RESPONSE_INVALID");
  const url = new URL(response.data.access_url);
  if (
    url.username ||
    url.password ||
    url.origin !== "https://app.upload-post.com" ||
    url.pathname !== "/connect"
  )
    throw new StudioError("UPLOAD_POST_RESPONSE_INVALID");
  return response.data.access_url;
}
