import { updateChannelSchema } from "../../../../domain/channel";
import { authenticated } from "../../../../server/auth/request";
import { requireOrigin } from "../../../../server/auth/session";
import {
  accountStatus,
  getChannel,
  policyHistory,
  updateChannel,
} from "../../../../server/channels";
import { apiError, json, requestJson } from "../../../../server/http";

type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    return json(
      await authenticated(async (tx) => ({
        channel: await getChannel(tx, id),
        history: await policyHistory(tx, id),
        accounts: await accountStatus(tx, id),
      })),
    );
  } catch (error) {
    return apiError(error);
  }
}
export async function PATCH(request: Request, { params }: Context) {
  try {
    requireOrigin(request);
    const { id } = await params;
    const input = await requestJson(request, updateChannelSchema);
    return json({
      channel: await authenticated((tx, identity) =>
        updateChannel(tx, identity, id, input),
      ),
    });
  } catch (error) {
    return apiError(error);
  }
}
