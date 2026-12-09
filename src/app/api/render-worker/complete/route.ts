import { StudioError } from "../../../../server/errors";
import { apiError, json } from "../../../../server/http";
import { verifyRenderToken } from "../../../../server/production/oidc";
import {
  asOwner,
  completeRender,
} from "../../../../server/production/render-queue";
import { mediaBucket, sha256Hex } from "../../../../server/production/runtime";
import { uuidParam } from "../../../../server/production/studio";

const MAX_BYTES = 90 * 1024 * 1024;
/**
 * Upload a finished file. kind=cover stores the cover image; kind=video stores
 * the MP4 and marks the render succeeded (send the cover first).
 */
export async function PUT(request: Request) {
  try {
    await verifyRenderToken(request);
    const url = new URL(request.url);
    const jobId = uuidParam(url.searchParams.get("job") ?? "");
    const renderId = uuidParam(url.searchParams.get("render") ?? "");
    const contentId = uuidParam(url.searchParams.get("content") ?? "");
    const kind = url.searchParams.get("kind");
    const size = Number(request.headers.get("content-length"));
    if (!size || size > MAX_BYTES) throw new StudioError("PAYLOAD_TOO_LARGE");
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength !== size) throw new StudioError("INVALID_REQUEST");
    const sha = await sha256Hex(bytes);
    const base = `renders/${contentId}/${renderId}`;
    if (kind === "cover") {
      await mediaBucket().put(`${base}/cover.jpg`, bytes, {
        httpMetadata: { contentType: "image/jpeg" },
      });
      return json({ ok: true });
    }
    if (kind !== "video") throw new StudioError("INVALID_REQUEST");
    const durationMs = Number(url.searchParams.get("durationMs"));
    const width = Number(url.searchParams.get("width"));
    const height = Number(url.searchParams.get("height"));
    if (!(durationMs > 0 && width > 0 && height > 0))
      throw new StudioError("INVALID_REQUEST");
    const key = `${base}/video-${sha.slice(0, 12)}.mp4`;
    await mediaBucket().put(key, bytes, {
      httpMetadata: { contentType: "video/mp4" },
    });
    const cover = await mediaBucket().head(`${base}/cover.jpg`);
    await asOwner((tx) =>
      completeRender(tx, {
        jobId,
        renderId,
        key,
        sha256: sha,
        durationMs: Math.round(durationMs),
        width,
        height,
        coverKey: cover ? `${base}/cover.jpg` : undefined,
      }),
    );
    return json({ ok: true, key });
  } catch (error) {
    return apiError(error);
  }
}
