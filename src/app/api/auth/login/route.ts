import { cookies } from "next/headers";
import { z } from "zod";
import { passwordMatches, readOwner } from "../../../../server/auth/owner";
import {
  authConfig,
  createSession,
  LoginLimiter,
  requireOrigin,
  SESSION_COOKIE,
} from "../../../../server/auth/session";
import { withDatabase } from "../../../../server/db/database";
import { StudioError } from "../../../../server/errors";
import { apiError, json, requestJson } from "../../../../server/http";

export const runtime = "nodejs";
const limiter = new LoginLimiter();
export async function POST(request: Request) {
  try {
    requireOrigin(request);
    limiter.take();
    const owner = await readOwner();
    if (!owner) throw new StudioError("AUTH_NOT_CONFIGURED");
    const { password } = await requestJson(
      request,
      z.object({ password: z.string().max(256) }).strict(),
      2048,
    );
    if (!(await passwordMatches(owner, password)))
      throw new StudioError("INVALID_CREDENTIALS");
    const session = await withDatabase((db) => createSession(db, owner));
    (await cookies()).set(SESSION_COOKIE, session.token, {
      httpOnly: true,
      secure: authConfig().secure,
      sameSite: "strict",
      path: "/",
      maxAge: session.maxAge,
    });
    return json({ authenticated: true });
  } catch (error) {
    return apiError(error);
  }
}
