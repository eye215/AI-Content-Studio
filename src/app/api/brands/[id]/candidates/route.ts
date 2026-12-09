import { z } from "zod";
import { authenticated } from "../../../../../server/auth/request";
import {
  requireOrigin,
  requireWrite,
} from "../../../../../server/auth/session";
import { apiError, json, requestJson } from "../../../../../server/http";
import {
  candidateForContent,
  listCandidates,
  nextUnscored,
  resetScores,
  saveScores,
  scoreBatch,
} from "../../../../../server/production/candidates";
import {
  brandPolicy,
  createContent,
  uuidParam,
} from "../../../../../server/production/studio";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const channelId = uuidParam((await params).id);
    return json(await authenticated((tx) => listCandidates(tx, channelId)));
  } catch (error) {
    return apiError(error);
  }
}

const schema = z.discriminatedUnion("action", [
  // One model call per request; the page repeats until nothing is left.
  z.object({ action: z.literal("analyze") }).strict(),
  z.object({ action: z.literal("reset") }).strict(),
  z.object({ action: z.literal("start"), candidateId: z.uuid() }).strict(),
]);

export async function POST(request: Request, { params }: Context) {
  try {
    requireOrigin(request);
    const channelId = uuidParam((await params).id);
    const input = await requestJson(request, schema);
    if (input.action === "start") {
      const id = await authenticated(async (tx, identity) => {
        requireWrite(identity);
        const topic = await candidateForContent(
          tx,
          channelId,
          input.candidateId,
        );
        return createContent(
          tx,
          identity.workspaceId,
          channelId,
          topic,
          input.candidateId,
        );
      });
      return json({ id }, 201);
    }
    if (input.action === "reset") {
      return json(
        await authenticated(async (tx, identity) => {
          requireWrite(identity);
          await resetScores(tx, channelId);
          return listCandidates(tx, channelId);
        }),
      );
    }
    const prepared = await authenticated(async (tx, identity) => {
      requireWrite(identity);
      return {
        policy: await brandPolicy(tx, channelId),
        rows: await nextUnscored(tx, channelId),
      };
    });
    if (prepared.rows.length) {
      const result = await scoreBatch(prepared.policy, prepared.rows);
      await authenticated((tx) => saveScores(tx, channelId, result));
    }
    return json(await authenticated((tx) => listCandidates(tx, channelId)));
  } catch (error) {
    return apiError(error);
  }
}
