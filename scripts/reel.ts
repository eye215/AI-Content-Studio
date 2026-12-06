import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ZodError } from "zod";
import { StudioError } from "../src/server/errors";
import { reelSchema } from "../src/server/reels/manifest";
import { renderReel } from "../src/server/reels/render";

try {
  const [command, path] = process.argv.slice(2);
  if (!["validate", "render"].includes(command) || !path)
    throw new StudioError("USAGE_REEL_validate_OR_render_MANIFEST");
  const manifest = reelSchema.parse(JSON.parse(await readFile(path, "utf8")));
  const result =
    command === "validate"
      ? {
          status: "manifest_valid",
          publication: "blocked",
          reason: "RENDER_AND_APPROVAL_REQUIRED",
        }
      : await renderReel(
          manifest,
          resolve("private/inputs"),
          resolve("private/reels"),
        );
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(
    JSON.stringify({
      status: "blocked",
      reasons:
        e instanceof ZodError
          ? e.issues.map((i) => ({
              path: i.path,
              code: i.code,
              message: i.message,
            }))
          : [
              e instanceof StudioError
                ? e.code
                : "INPUT_OR_RUNTIME_UNAVAILABLE",
            ],
    }),
  );
  process.exitCode = 1;
}
