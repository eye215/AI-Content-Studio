import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { publicError, StudioError } from "./errors";

const statuses: Record<string, number> = {
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  WORKSPACE_ACCESS_DENIED: 403,
  ORIGIN_REJECTED: 403,
  INVALID_REQUEST: 400,
  PAYLOAD_TOO_LARGE: 413,
  LOGIN_RATE_LIMITED: 429,
  AUTH_NOT_CONFIGURED: 503,
  AUTH_CONFIGURATION_INVALID: 503,
  AUTH_ORIGIN_INVALID: 503,
  NOT_FOUND: 404,
  CONFLICT: 409,
  REVIEW_ARTIFACT_CHANGED: 409,
  REVIEW_ARTIFACT_UNAVAILABLE: 409,
  REVIEW_SUPERSEDED: 409,
  NEW_REVISION_REQUIRED: 409,
  REVISION_PARENT_INVALID: 409,
  ACCOUNT_ALREADY_MAPPED: 409,
  ACCOUNT_IDENTITY_UNVERIFIED: 409,
  PROFILE_UNAVAILABLE: 409,
  RESEARCH_DAILY_LIMIT: 429,
  RESEARCH_COOLDOWN: 429,
  YOUTUBE_API_KEY_MISSING: 503,
  UPLOAD_POST_CREDENTIALS_MISSING: 503,
  UPLOAD_POST_AUTH_FAILED: 502,
  UPLOAD_POST_UNAVAILABLE: 502,
  UPLOAD_POST_RESPONSE_INVALID: 502,
  YOUTUBE_ACCESS_OR_QUOTA_BLOCKED: 503,
  YOUTUBE_UNAVAILABLE: 502,
  YOUTUBE_RESPONSE_INVALID: 502,
  TOPICS_REQUIRED: 400,
};
export const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", Vary: "Cookie" },
  });
export function apiError(error: unknown) {
  const safe = publicError(error);
  return json(
    { error: { ...safe, requestId: randomUUID() } },
    statuses[safe.code] ?? 500,
  );
}
/** Bound the stream, including chunked requests without Content-Length. */
export async function requestJson<T>(
  request: Request,
  schema: z.ZodType<T>,
  limit = 16_384,
): Promise<T> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  )
    throw new StudioError("INVALID_REQUEST");
  if (Number(request.headers.get("content-length")) > limit)
    throw new StudioError("PAYLOAD_TOO_LARGE");
  const reader = request.body?.getReader();
  if (!reader) throw new StudioError("INVALID_REQUEST");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new StudioError("PAYLOAD_TOO_LARGE");
      }
      chunks.push(value);
    }
    const result = schema.safeParse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
    if (!result.success) throw new StudioError("INVALID_REQUEST");
    return result.data;
  } catch (error) {
    if (error instanceof StudioError) throw error;
    throw new StudioError("INVALID_REQUEST");
  } finally {
    reader.releaseLock();
  }
}
