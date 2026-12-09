import { authenticated } from "../../../../../server/auth/request";
import {
  requireOrigin,
  requireWrite,
} from "../../../../../server/auth/session";
import { StudioError } from "../../../../../server/errors";
import { apiError, json } from "../../../../../server/http";
import {
  mediaBucket,
  sha256Hex,
} from "../../../../../server/production/runtime";
import {
  brandPolicy,
  registerAsset,
  uuidParam,
} from "../../../../../server/production/studio";

// Character board / reference images per brand, kept in private R2.
type Context = { params: Promise<{ id: string }> };
const MAX_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

async function list(
  tx: Parameters<Parameters<typeof authenticated>[0]>[0],
  channelId: string,
) {
  const r = await tx.query<{
    id: string;
    filename: string | null;
    created_at: Date;
  }>(
    `SELECT id, provenance_json->>'filename' AS filename, created_at FROM studio.media_assets
     WHERE provenance_json->>'kind' = 'character_reference' AND provenance_json->>'channelId' = $1
     ORDER BY created_at DESC LIMIT 20`,
    [channelId],
  );
  return r.rows.map((x) => ({
    id: x.id,
    filename: x.filename ?? "",
    createdAt: x.created_at.toISOString(),
  }));
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const channelId = uuidParam((await params).id);
    return json({
      references: await authenticated((tx) => list(tx, channelId)),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    requireOrigin(request);
    const channelId = uuidParam((await params).id);
    const { workspaceId } = await authenticated(async (tx, identity) => {
      requireWrite(identity);
      await brandPolicy(tx, channelId);
      return identity;
    });
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new StudioError("INVALID_REQUEST");
    const ext = TYPES[file.type];
    if (!ext) throw new StudioError("REFERENCE_TYPE_INVALID");
    if (file.size <= 0 || file.size > MAX_BYTES)
      throw new StudioError("REFERENCE_TOO_LARGE");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha = await sha256Hex(bytes);
    const key = `refs/${channelId}/${sha.slice(0, 16)}.${ext}`;
    await mediaBucket().put(key, bytes, {
      httpMetadata: { contentType: file.type },
    });
    const references = await authenticated(async (tx) => {
      await registerAsset(tx, workspaceId, {
        key,
        sha256: sha,
        mime: file.type,
        provenance: {
          kind: "character_reference",
          channelId,
          filename: file.name.slice(0, 120),
          uploadedAt: new Date().toISOString(),
        },
      });
      return list(tx, channelId);
    });
    return json({ references }, 201);
  } catch (error) {
    return apiError(error);
  }
}
