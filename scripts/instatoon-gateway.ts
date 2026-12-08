import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readInstatoonConfig } from "../src/server/instatoon/client";

try {
  process.loadEnvFile(".env.local");
} catch {}
const config = readInstatoonConfig();
if (config?.mode !== "bridge") throw Error("INSTATOON_BRIDGE_NOT_CONFIGURED");
const hash = createHash("sha256").update(config.key).digest("hex"),
  folder = ".local/deploy/instatoon-phase1";
await mkdir(folder, { recursive: true, mode: 0o700 });
for (const file of [
  "index.mjs",
  "handler.ts",
  "episode-production.ts",
  "model-roles.ts",
]) {
  const source = await readFile(
    `supabase/functions/instatoon-phase1/${file}`,
    "utf8",
  );
  await writeFile(
    `${folder}/${file}`,
    source.replace("__DEPLOYMENT_PIN__", hash),
    { mode: 0o600 },
  );
}
console.log(
  "Prepared private gateway deployment files. No credentials printed. Existing Supabase Functions and data are unchanged.",
);
