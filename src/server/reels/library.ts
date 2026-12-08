import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { StudioError } from "../errors";
import { privateFile } from "./files";
export const receiptSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  workspaceId: z.uuid(),
  channelId: z.uuid(),
  title: z.string(),
  status: z.literal("rendered"),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  durationMs: z.number(),
  createdAt: z.string(),
  humanReview: z.literal("pending"),
  artwork: z.literal("built-in-vector").optional(),
});
export type Receipt = z.infer<typeof receiptSchema>;
export function reelDirectory(
  workspaceId: string,
  channelId: string,
  id: string,
) {
  if (
    !z.uuid().safeParse(workspaceId).success ||
    !z.uuid().safeParse(channelId).success ||
    !/^[a-f0-9]{64}$/.test(id)
  )
    throw new StudioError("NOT_FOUND");
  return resolve("private/reels", workspaceId, channelId, id);
}
export async function listReels(workspaceId: string, channelIds: string[]) {
  const results: Receipt[] = [];
  for (const channelId of channelIds) {
    const parent = resolve("private/reels", workspaceId, channelId);
    let entries: string[];
    try {
      entries = await readdir(parent);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw e;
    }
    for (const id of entries) {
      if (!/^[a-f0-9]{64}$/.test(id)) continue;
      try {
        const path = await privateFile(
          resolve("private/reels"),
          join(workspaceId, channelId, id, "receipt.json"),
        );
        const r = receiptSchema.parse(JSON.parse(await readFile(path, "utf8")));
        if (
          r.workspaceId === workspaceId &&
          r.channelId === channelId &&
          r.id === id
        )
          results.push(r);
      } catch {
        /* Incomplete or failed jobs are never shown as rendered. */
      }
    }
  }
  return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function byteRange(value: string | null, size: number) {
  if (!value) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]));
  const end =
    match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start > end ||
    start >= size
  )
    return null;
  return { start, end, partial: true };
}
