import { revisePolicySchema } from "../../../../../domain/channel";
import { authenticated } from "../../../../../server/auth/request";
import { requireOrigin } from "../../../../../server/auth/session";
import { revisePolicy } from "../../../../../server/channels";
import { apiError, json, requestJson } from "../../../../../server/http";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    requireOrigin(request);
    const { id } = await params;
    const input = await requestJson(request, revisePolicySchema);
    return json(
      {
        channel: await authenticated((tx, identity) =>
          revisePolicy(tx, identity, id, input),
        ),
      },
      201,
    );
  } catch (error) {
    return apiError(error);
  }
}
