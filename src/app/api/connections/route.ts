import { authenticated } from "../../../server/auth/request";
import { requireOrigin } from "../../../server/auth/session";
import { getChannel } from "../../../server/channels";
import {
  connectionInput,
  listMappings,
  mapDestination,
  requireProviderOwner,
} from "../../../server/connections";
import { StudioError } from "../../../server/errors";
import { apiError, json, requestJson } from "../../../server/http";
import {
  connectionLink,
  destinations,
  uploadPostSnapshot,
} from "../../../server/providers/upload-post";
export async function GET() {
  try {
    const mappings = await authenticated(async (tx, id) => {
      await requireProviderOwner(id);
      return listMappings(tx);
    });
    const snapshot = await uploadPostSnapshot();
    return json({ destinations: destinations(snapshot.profiles), mappings });
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(request: Request) {
  try {
    requireOrigin(request);
    const input = await requestJson(request, connectionInput);
    await authenticated(async (tx, id) => {
      await requireProviderOwner(id);
      const c = await getChannel(tx, input.channelId);
      if (c.status === "archived" || c.revision !== input.expectedRevision)
        throw new StudioError("CONFLICT");
    });
    const snapshot = await uploadPostSnapshot();
    const destination = destinations(snapshot.profiles).find(
      (d) => d.profile === input.profile,
    );
    if (!destination || destination.blocked)
      throw new StudioError("PROFILE_UNAVAILABLE");
    if (input.action === "connect")
      return json({ url: await connectionLink(input.profile) });
    return json(
      await authenticated(async (tx, id) => {
        await requireProviderOwner(id);
        return mapDestination(tx, id, input, destination);
      }),
    );
  } catch (e) {
    return apiError(e);
  }
}
