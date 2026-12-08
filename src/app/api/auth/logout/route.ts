import { cookies } from "next/headers";
import { authenticated } from "../../../../server/auth/request";
import {
  authConfig,
  requireOrigin,
  revokeSession,
  SESSION_COOKIE,
} from "../../../../server/auth/session";
import { apiError, json } from "../../../../server/http";

export async function POST(request: Request) {
  try {
    requireOrigin(request);
    await authenticated(revokeSession);
    (await cookies()).set(SESSION_COOKIE, "", {
      httpOnly: true,
      secure: authConfig().secure,
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
    return json({ authenticated: false });
  } catch (error) {
    return apiError(error);
  }
}
