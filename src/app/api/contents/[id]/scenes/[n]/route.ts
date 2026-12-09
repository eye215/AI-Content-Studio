import { authenticated } from "../../../../../../server/auth/request";
import {
  requireOrigin,
  requireWrite,
} from "../../../../../../server/auth/session";
import { StudioError } from "../../../../../../server/errors";
import { apiError, json } from "../../../../../../server/http";
import {
  mediaBucket,
  sha256Hex,
} from "../../../../../../server/production/runtime";
import {
  appendVersion,
  loadContent,
  registerAsset,
  type Timeline,
  uuidParam,
} from "../../../../../../server/production/studio";

// Use your own picture for a scene (e.g. drawn in the ChatGPT app or a product
// photo). Uploads do not spend the Workers AI free allocation.
type Context = { params: Promise<{ id: string; n: string }> };
const MAX_BYTES = 15 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request, { params }: Context) {
  try {
    requireOrigin(request);
    const p = await params;
    const contentId = uuidParam(p.id);
    const scene = Number(p.n);
    if (!Number.isInteger(scene) || scene < 1 || scene > 10)
      throw new StudioError("INVALID_REQUEST");
    const { workspaceId, channelId } = await authenticated(
      async (tx, identity) => {
        requireWrite(identity);
        const detail = await loadContent(tx, contentId);
        if (!detail.latest?.script?.scenes[scene - 1])
          throw new StudioError("SCRIPT_REQUIRED");
        return {
          workspaceId: identity.workspaceId,
          channelId: detail.content.channelId,
        };
      },
    );
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new StudioError("INVALID_REQUEST");
    const ext = TYPES[file.type];
    if (!ext) throw new StudioError("REFERENCE_TYPE_INVALID");
    if (file.size <= 0 || file.size > MAX_BYTES)
      throw new StudioError("UPLOAD_TOO_LARGE");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha = await sha256Hex(bytes);
    const key = `media/${channelId}/${contentId}/scene-${scene}-upload-${sha.slice(0, 12)}.${ext}`;
    await mediaBucket().put(key, bytes, {
      httpMetadata: { contentType: file.type },
    });
    const detail = await authenticated(async (tx) => {
      const assetId = await registerAsset(tx, workspaceId, {
        key,
        sha256: sha,
        mime: file.type,
        provenance: {
          kind: "image_upload",
          scene,
          filename: file.name.slice(0, 120),
          uploadedAt: new Date().toISOString(),
        },
      });
      const fresh = await loadContent(tx, contentId);
      const timeline: Timeline = {
        images: {
          ...(fresh.latest?.timeline.images ?? {}),
          [String(scene)]: assetId,
        },
        voice: fresh.latest?.timeline.voice,
      };
      const models = (fresh.latest?.models ?? {}) as {
        images?: Record<string, unknown>;
      };
      await appendVersion(tx, workspaceId, contentId, {
        timeline,
        models: {
          images: {
            ...(models.images ?? {}),
            [String(scene)]: { model: "upload", filename: file.name },
          },
        },
      });
      return loadContent(tx, contentId);
    });
    return json(detail);
  } catch (error) {
    return apiError(error);
  }
}
