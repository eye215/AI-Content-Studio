import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readOwner } from "../src/server/auth/owner";
import {
  InstatoonClient,
  readInstatoonConfig,
} from "../src/server/instatoon/client";

try {
  process.loadEnvFile(".env.local");
} catch {}
const owner = await readOwner(),
  config = readInstatoonConfig();
if (!owner || !config) throw Error("NOT_CONFIGURED");
const identity = {
    ...owner,
    role: "admin" as const,
    sessionId: crypto.randomUUID(),
  },
  client = new InstatoonClient(config);
const folder = join(".local", "instatoon-ai");
await mkdir(folder, { recursive: true, mode: 0o700 });
async function call(input: Record<string, unknown>) {
  const { value } = await client.request(identity, "/instatoon/production", {
    method: "POST",
    diagnostic: true,
    production: true,
    body: JSON.stringify(input),
  });
  return value as Record<string, unknown>;
}
const [command, id] = process.argv.slice(2);
if (command === "reference") {
  const result = await call({ action: "character_image" });
  if (result.status !== "generated" || typeof result.b64_image !== "string") {
    console.log(JSON.stringify(result));
    process.exitCode = 2;
  } else {
    await writeFile(
      join(folder, "reference.jpg"),
      Buffer.from(result.b64_image, "base64"),
      { mode: 0o600 },
    );
    await writeFile(
      join(folder, "reference-receipt.json"),
      JSON.stringify(
        {
          ...result,
          b64_image: undefined,
          createdAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
    console.log(
      JSON.stringify({
        status: result.status,
        model: result.model,
        path: join(folder, "reference.jpg"),
      }),
    );
  }
} else if (command === "reference-qc") {
  const image =
      "data:image/jpeg;base64," +
      (await readFile(join(folder, "reference.jpg"))).toString("base64"),
    result = await call({ action: "character_qc", images: [image] });
  await writeFile(
    join(folder, "reference-qc.json"),
    JSON.stringify(result, null, 2),
    { mode: 0o600 },
  );
  console.log(JSON.stringify(result));
} else if (command === "plan" && id) {
  const result = await call({ action: "storyboard", episodeId: id });
  await writeFile(
    join(folder, `${id}-storyboard.json`),
    JSON.stringify(result, null, 2),
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      status: result.status,
      model: result.model,
      scenes: (result.storyboard as { scenes?: unknown[] } | undefined)?.scenes
        ?.length,
    }),
  );
} else throw Error("USAGE_reference_reference-qc_plan_EPISODE_UUID");
