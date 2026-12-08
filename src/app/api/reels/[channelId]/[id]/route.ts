import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { authenticated } from "../../../../../server/auth/request";
import { StudioError } from "../../../../../server/errors";
import { apiError } from "../../../../../server/http";
import { privateFile } from "../../../../../server/reels/files";
import { byteRange, reelDirectory } from "../../../../../server/reels/library";
import { loadReviewArtifact } from "../../../../../server/reels/review-artifact";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  context: { params: Promise<{ channelId: string; id: string }> },
) {
  try {
    const { channelId, id } = await context.params;
    const query = new URL(request.url).searchParams;
    const file = query.get("file") || "video";
    if (
      !["video", "post", "storyboard", "cover"].includes(file) ||
      [...query.keys()].some((k) => !["file", "download"].includes(k))
    )
      throw new StudioError("INVALID_REQUEST");
    const filename = (
      {
        video: "video.mp4",
        post: "post.txt",
        storyboard: "manifest.json",
        cover: "cover.jpg",
      } as const
    )[file as "video" | "post" | "storyboard" | "cover"];
    const path = await authenticated(async (tx, identity) => {
      reelDirectory(identity.workspaceId, channelId, id);
      const channel = await tx.query(
        "SELECT id FROM studio.channels WHERE id=$1",
        [channelId],
      );
      if (!channel.rows.length) throw new StudioError("NOT_FOUND");
      try {
        if (file !== "video" || query.get("download") === "1")
          await loadReviewArtifact(identity.workspaceId, channelId, id);
        return await privateFile(
          "private/reels",
          `${identity.workspaceId}/${channelId}/${id}/${filename}`,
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
      "Content-Type":
        file === "post"
          ? "text/plain; charset=utf-8"
          : file === "storyboard"
            ? "application/json"
            : file === "cover"
              ? "image/jpeg"
              : "video/mp4",
      ...(query.get("download") === "1"
        ? {
            "Content-Disposition": `attachment; filename="instatoon-${id.slice(0, 12)}-${filename}"`,
          }
        : {}),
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
