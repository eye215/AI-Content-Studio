import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { authenticated } from "../../../../../server/auth/request";
import { StudioError } from "../../../../../server/errors";
import { apiError } from "../../../../../server/http";
import { privateFile } from "../../../../../server/reels/files";
import { byteRange, reelDirectory } from "../../../../../server/reels/library";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  context: { params: Promise<{ channelId: string; id: string }> },
) {
  try {
    const { channelId, id } = await context.params;
    const path = await authenticated(async (tx, identity) => {
      reelDirectory(identity.workspaceId, channelId, id);
      const channel = await tx.query(
        "SELECT id FROM studio.channels WHERE id=$1",
        [channelId],
      );
      if (!channel.rows.length) throw new StudioError("NOT_FOUND");
      try {
        return await privateFile(
          "private/reels",
          `${identity.workspaceId}/${channelId}/${id}/video.mp4`,
        );
      } catch {
        throw new StudioError("NOT_FOUND");
      }
    });
    const size = (await stat(path)).size;
    const range = byteRange(request.headers.get("range"), size);
    if (!range)
      return new Response(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${size}`,
          "Cache-Control": "no-store",
        },
      });
    const headers: Record<string, string> = {
      "Content-Type": "video/mp4",
      "Content-Length": String(range.end - range.start + 1),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    };
    if (range.partial)
      headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
    return new Response(
      Readable.toWeb(
        createReadStream(path, { start: range.start, end: range.end }),
      ) as ReadableStream,
      { status: range.partial ? 206 : 200, headers },
    );
  } catch (e) {
    return apiError(e);
  }
}
