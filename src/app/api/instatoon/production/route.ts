import { z } from "zod";
import { authenticated } from "../../../../server/auth/request";
import { requireOrigin, requireWrite } from "../../../../server/auth/session";
import { getChannel } from "../../../../server/channels";
import { StudioError } from "../../../../server/errors";
import { apiError, json, requestJson } from "../../../../server/http";
import {
  InstatoonClient,
  readInstatoonConfig,
} from "../../../../server/instatoon/client";
import {
  loadPlan,
  nvidiaProduction,
  planSchema,
  renderToon,
} from "../../../../server/instatoon/production";
export const runtime = "nodejs";
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("plan"), episodeId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal("test"),
      task: z
        .enum([
          "script",
          "character_image",
          "character_qc",
          "video_qc",
          "post",
          "ocr",
          "safety",
          "script_backup",
        ])
        .default("script"),
    })
    .strict(),
  z
    .object({
      action: z.literal("render"),
      channelId: z.uuid(),
      plan: planSchema,
      artwork: z.literal("built-in-vector"),
      revisionOf: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .strict(),
]);
const jobs = new Set<string>();
export async function POST(request: Request) {
  let job: string | undefined;
  try {
    requireOrigin(request);
    const input = await requestJson(request, schema, 64000),
      identity = await authenticated(async (_tx, id) => {
        requireWrite(id);
        return id;
      }),
      config = readInstatoonConfig();
    if (!config) throw new StudioError("INSTATOON_NOT_CONFIGURED");
    const client = new InstatoonClient(config);
    client.authorize(identity);
    const reply = async (value: unknown, status = 200) => {
      await authenticated(async (_tx, current) => {
        if (current.sessionId !== identity.sessionId)
          throw new StudioError("UNAUTHENTICATED");
      });
      return json(value, status);
    };
    if (input.action === "test")
      return await reply(
        await nvidiaProduction(client, identity, "test", { task: input.task }),
      );
    if (input.action === "plan")
      return await reply(await loadPlan(client, identity, input.episodeId));
    if (process.env.STUDIO_RUNTIME === "cloudflare")
      throw new StudioError("RENDER_RUNTIME_UNAVAILABLE");
    await authenticated(async (tx, current) => {
      if (current.sessionId !== identity.sessionId)
        throw new StudioError("UNAUTHENTICATED");
      const c = await getChannel(tx, input.channelId);
      if (c.status === "archived" || !c.activePolicy)
        throw new StudioError("CONFLICT");
    });
    const source = await loadPlan(client, identity, input.plan.episodeId);
    if (
      input.plan.episodeNo !== source.episodeNo ||
      input.plan.title !== source.title ||
      input.plan.synopsis !== source.synopsis ||
      JSON.stringify(input.plan.character) !==
        JSON.stringify(source.character) ||
      input.plan.scenes.length !== source.scenes.length ||
      input.plan.scenes.some(
        (s, i) => s.caption !== source.scenes[i].caption,
      ) ||
      input.plan.origin !== "existing-storyboard"
    )
      throw new StudioError("INSTATOON_SOURCE_CHANGED");
    if (jobs.has(identity.workspaceId))
      throw new StudioError("INSTATOON_RENDER_BUSY");
    job = identity.workspaceId;
    jobs.add(job);
    const receipt = await renderToon(
      input.plan,
      identity.workspaceId,
      input.channelId,
      "private/reels",
      input.revisionOf,
    );
    return await reply(receipt, 201);
  } catch (e) {
    return apiError(e);
  } finally {
    if (job) jobs.delete(job);
  }
}
