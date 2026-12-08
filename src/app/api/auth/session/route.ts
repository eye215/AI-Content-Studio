import { authenticated } from "../../../../server/auth/request";
import { apiError, json } from "../../../../server/http";

export async function GET() {
  try {
    const workspace = await authenticated(async (tx, identity) => {
      const result = await tx.query<{
        name: string;
        timezone: string;
        paused: boolean;
      }>("SELECT name,timezone,paused FROM studio.workspaces WHERE id=$1", [
        identity.workspaceId,
      ]);
      return { ...result.rows[0], role: identity.role };
    });
    return json({ authenticated: true, workspace });
  } catch (error) {
    return apiError(error);
  }
}
