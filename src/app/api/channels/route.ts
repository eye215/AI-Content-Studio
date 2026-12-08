import { createChannelSchema } from "../../../domain/channel";
import { authenticated } from "../../../server/auth/request";
import { requireOrigin } from "../../../server/auth/session";
import { createChannel, listChannels } from "../../../server/channels";
import { apiError, json, requestJson } from "../../../server/http";
export async function GET() {
  try {
    return json({ channels: await authenticated(listChannels) });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  try {
    requireOrigin(request);
    const input = await requestJson(request, createChannelSchema);
    return json(
      {
        channel: await authenticated((tx, identity) =>
          createChannel(tx, identity, input),
        ),
      },
      201,
    );
  } catch (error) {
    return apiError(error);
  }
}
