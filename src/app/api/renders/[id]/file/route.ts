import { authenticated } from "../../../../../server/auth/request";
import { StudioError } from "../../../../../server/errors";
import { apiError } from "../../../../../server/http";
import { streamObject } from "../../../../../server/production/runtime";
import { uuidParam } from "../../../../../server/production/studio";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const render = await authenticated(async (tx) => {
      const r = await tx.query<{
        object_key: string;
        title: string;
        qc_json: { cover?: string };
      }>(
        `SELECT r.object_key, c.title, r.qc_json FROM studio.renders r
         JOIN studio.content_versions v ON v.id = r.version_id
         JOIN studio.contents c ON c.id = v.content_id
         WHERE r.id = $1 AND r.status = 'succeeded'`,
        [id],
      );
      if (!r.rows[0]) throw new StudioError("NOT_FOUND");
      return r.rows[0];
    });
    const url = new URL(request.url);
    if (url.searchParams.get("cover") === "1") {
      if (!render.qc_json?.cover) throw new StudioError("NOT_FOUND");
      return await streamObject(request, render.qc_json.cover, "image/jpeg");
    }
    const download = url.searchParams.get("download") === "1";
    const name = `${render.title.replace(/[\\/:*?"<>|]/g, "").slice(0, 60) || "video"}.mp4`;
    return await streamObject(
      request,
      render.object_key,
      "video/mp4",
      download ? name : undefined,
    );
  } catch (error) {
    return apiError(error);
  }
}
