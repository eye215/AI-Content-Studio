import { z } from "zod";
import { authenticated } from "../../../../server/auth/request";
import { requireOrigin } from "../../../../server/auth/session";
import { StudioError } from "../../../../server/errors";
import { apiError, json, requestJson } from "../../../../server/http";
import {
  InstatoonClient,
  readInstatoonConfig,
  runCatalogDiagnostics,
} from "../../../../server/instatoon/client";

const schema = z.object({ kind: z.literal("catalog") }).strict();
export async function POST(request: Request) {
  try {
    requireOrigin(request);
    await requestJson(request, schema);
    const identity = await authenticated(async (_tx, id) => id),
      config = readInstatoonConfig();
    if (!config) throw new StudioError("INSTATOON_NOT_CONFIGURED");
    const receipt = await runCatalogDiagnostics(
      new InstatoonClient(config),
      identity,
    );
    await authenticated(async (_tx, current) => {
      if (current.sessionId !== identity.sessionId)
        throw new StudioError("UNAUTHENTICATED");
    });
    return json(receipt);
  } catch (error) {
    return apiError(error);
  }
}
