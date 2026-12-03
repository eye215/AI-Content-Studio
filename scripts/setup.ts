import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

const adminPassword = randomBytes(24).toString("hex");
const appPassword = randomBytes(24).toString("hex");
const env = [
  "STUDIO_DATABASE=pglite",
  "STUDIO_DEPLOYMENT=local",
  "STUDIO_DATA_DIR=.local/database",
  "STUDIO_ORIGIN=http://127.0.0.1:3000",
  `STUDIO_SESSION_SECRET=${randomBytes(32).toString("base64url")}`,
  `STUDIO_ENCRYPTION_KEY=${randomBytes(32).toString("base64")}`,
  `POSTGRES_ADMIN_PASSWORD=${adminPassword}`,
  `POSTGRES_APP_PASSWORD=${appPassword}`,
  `DATABASE_ADMIN_URL=postgresql://studio_admin:${adminPassword}@127.0.0.1:5432/studio`,
  `DATABASE_URL=postgresql://studio_app:${appPassword}@127.0.0.1:5432/studio`,
  "STUDIO_PUBLISH_ENABLED=false",
  "STUDIO_MONTHLY_BUDGET_MINOR=0",
  "STUDIO_PAID_CALLS_ENABLED=false",
  "STUDIO_REMOTION_LICENSE_CONFIRMED=false",
  "",
].join("\n");
try {
  await writeFile(".env.local", env, { flag: "wx", mode: 0o600 });
  console.log(
    "Created ignored .env.local with random local secrets. Existing values are never overwritten. No external account was connected.",
  );
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === "EEXIST")
    console.log(".env.local already exists; left unchanged.");
  else {
    console.error("Local setup failed; no secret values printed.");
    process.exitCode = 1;
  }
}
