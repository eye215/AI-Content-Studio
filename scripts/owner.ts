import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  authDirectory,
  newOwner,
  provisionWorkspace,
  readOwner,
} from "../src/server/auth/owner";
import { authConfig } from "../src/server/auth/session";
import { readConfig } from "../src/server/config";
import {
  type Database,
  openEmbedded,
  openPostgres,
} from "../src/server/db/database";
import { migrate } from "../src/server/db/migrations";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* Environment may be supplied directly. */
}
let db: Database | undefined;
const created: string[] = [];
try {
  authConfig();
  const rotate = process.argv[2] === "rotate";
  const previous = await readOwner();
  if ((!rotate && previous) || (rotate && !previous))
    throw new Error("OWNER_STATE_MISMATCH");
  const dir = authDirectory();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (process.platform === "win32") {
    const user = execFileSync("whoami", [], {
      encoding: "utf8",
      windowsHide: true,
    }).trim();
    execFileSync(
      "icacls",
      [
        dir,
        "/inheritance:r",
        "/grant:r",
        `${user}:(OI)(CI)F`,
        "*S-1-5-18:(OI)(CI)F",
        "/Q",
      ],
      { stdio: "ignore", windowsHide: true },
    );
  } else await chmod(dir, 0o700);
  const password = randomBytes(24).toString("base64url");
  const fresh = await newOwner(password);
  const owner = previous
    ? { ...fresh, userId: previous.userId, workspaceId: previous.workspaceId }
    : fresh;
  const ownerPath = resolve(dir, rotate ? "owner.next.json" : "owner.json");
  const accessPath = resolve(
    dir,
    rotate ? "operator-access.next.txt" : "operator-access.txt",
  );
  await writeFile(ownerPath, JSON.stringify(owner), {
    flag: "wx",
    mode: 0o600,
  });
  created.push(ownerPath);
  await writeFile(
    accessPath,
    `AI Content Studio local operator\nURL: ${authConfig().origin}/login\nPassword: ${password}\nKeep this file private. Never paste its contents into a chat, screenshot or commit.\n`,
    { flag: "wx", mode: 0o600 },
  );
  created.push(accessPath);
  if (rotate) {
    // Change the credential revision atomically; all previous sessions fail validation.
    await rename(accessPath, resolve(dir, "operator-access.txt"));
    await rename(ownerPath, resolve(dir, "owner.json"));
  } else {
    const config = readConfig();
    db =
      config.database === "postgres"
        ? await openPostgres(process.env.DATABASE_ADMIN_URL ?? "", true)
        : await openEmbedded(process.env.STUDIO_DATA_DIR ?? ".local/database");
    await migrate(db);
    await provisionWorkspace(
      db,
      owner,
      process.env.STUDIO_WORKSPACE_NAME ?? "나의 콘텐츠 스튜디오",
    );
  }
  created.length = 0;
  console.log(
    `Operator ${rotate ? "credential rotated; previous sessions invalidated" : "workspace initialized"}. Private sign-in details: .local/auth/operator-access.txt (or configured STUDIO_AUTH_DIR). Values were not printed.`,
  );
} catch {
  // Only remove the exact files exclusively created by this attempt.
  for (const file of created) await rm(file, { force: true });
  console.error(
    "Operator setup failed. Stop the local server, check private auth files and configuration, then retry. Existing credentials are never overwritten by init; values were not printed.",
  );
  process.exitCode = 1;
} finally {
  await db?.close();
}
