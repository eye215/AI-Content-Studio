import { z } from "zod";
import { authenticated } from "../../../server/auth/request";
import { StudioError } from "../../../server/errors";
import { apiError, json } from "../../../server/http";
import {
  InstatoonClient,
  readInstatoonConfig,
  tables,
} from "../../../server/instatoon/client";

const querySchema = z
  .object({
    view: z.enum(tables).default("story_archive"),
    page: z.coerce.number().int().min(0).max(500).default(0),
    q: z.string().max(100).default(""),
  })
  .strict();
export async function GET(request: Request) {
  try {
    const parsed = querySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!parsed.success) throw new StudioError("INVALID_REQUEST");
    const identity = await authenticated(async (_tx, id) => id),
      config = readInstatoonConfig();
    if (!config) throw new StudioError("INSTATOON_NOT_CONFIGURED");
    const { view, page, q } = parsed.data,
      data = await new InstatoonClient(config).list(identity, view, page, q);
    await authenticated(async (_tx, current) => {
      if (current.sessionId !== identity.sessionId)
        throw new StudioError("UNAUTHENTICATED");
    });
    return json(data);
  } catch (error) {
    return apiError(error);
  }
}
