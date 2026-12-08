import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { Database } from "../db/database";
import { StudioError } from "../errors";

const derive = promisify(scrypt);
const ownerSchema = z
  .object({
    userId: z.uuid(),
    workspaceId: z.uuid(),
    revision: z.uuid(),
    salt: z.string().regex(/^[a-f0-9]{64}$/),
    passwordHash: z.string().regex(/^[a-f0-9]{128}$/),
  })
  .strict();
export type Owner = z.infer<typeof ownerSchema>;
export function authDirectory() {
  // Provisioned at runtime; private files must never enter a deployment trace.
  return resolve(
    /* turbopackIgnore: true */ process.env.STUDIO_AUTH_DIR || ".local/auth",
  );
}
export async function readOwner(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Owner | null> {
  if (env.STUDIO_OWNER_JSON !== undefined) {
    try {
      return ownerSchema.parse(JSON.parse(env.STUDIO_OWNER_JSON));
    } catch {
      throw new StudioError("AUTH_CONFIGURATION_INVALID");
    }
  }
  try {
    return ownerSchema.parse(
      JSON.parse(
        await readFile(resolve(authDirectory(), "owner.json"), "utf8"),
      ),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new StudioError("AUTH_CONFIGURATION_INVALID");
  }
}
export async function passwordMatches(owner: Owner, password: string) {
  if (password.length < 12 || password.length > 256) return false;
  const key = (await derive(password, owner.salt, 64)) as Buffer;
  return timingSafeEqual(key, Buffer.from(owner.passwordHash, "hex"));
}
export async function newOwner(password: string): Promise<Owner> {
  if (password.length < 16 || password.length > 256)
    throw new StudioError("PASSWORD_LENGTH_INVALID");
  const salt = randomBytes(32).toString("hex");
  return {
    userId: randomUUID(),
    workspaceId: randomUUID(),
    revision: randomUUID(),
    salt,
    passwordHash: ((await derive(password, salt, 64)) as Buffer).toString(
      "hex",
    ),
  };
}
/** CLI only: provisioning needs the migration owner, never the runtime login. */
export async function provisionWorkspace(
  db: Database,
  owner: Owner,
  name: string,
) {
  const label = z.string().trim().min(1).max(120).parse(name);
  await db.transaction(async (tx) => {
    await tx.query("INSERT INTO studio.workspaces(id,name) VALUES($1,$2)", [
      owner.workspaceId,
      label,
    ]);
    await tx.query(
      "INSERT INTO studio.memberships(workspace_id,user_id,role) VALUES($1,$2,'admin')",
      [owner.workspaceId, owner.userId],
    );
  });
}
