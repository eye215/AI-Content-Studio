import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { encoding: "utf8", windowsHide: true },
)
  .split("\0")
  .filter(Boolean);
const forbiddenFile =
  /(^|\/)(?:\.env(?:\.(?!example$).+)?)$|\.(?:pem|key|mp4|mov|wav|mp3|sqlite3?)$/i;
const assignment =
  /(?:access_token|refresh_token|client_secret|api_key|STUDIO_SESSION_SECRET|STUDIO_ENCRYPTION_KEY|INSTATOON_SUPABASE_SERVER_KEY|INSTATOON_SUPABASE_BRIDGE_TOKEN)\s*[=:]\s*["']?([A-Za-z0-9_./+~-]{24,})/gi;
const failures: string[] = [];
for (const file of files) {
  if (
    forbiddenFile.test(file) ||
    /^(?:\.local|private|artifacts|pgdata)\//.test(file)
  ) {
    failures.push(file);
    continue;
  }
  if (file === "package-lock.json") continue;
  const source = await readFile(file, "utf8");
  if (
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(source) ||
    [...source.matchAll(assignment)].length
  )
    failures.push(file);
}
if (failures.length) {
  console.error(
    `Potential secret/private artifact in: ${[...new Set(failures)].join(", ")}. Values were not printed.`,
  );
  process.exitCode = 1;
} else
  console.log(
    `PASS: ${files.length} tracked/unignored files; no prohibited secret assignments or private artifacts. This heuristic does not replace review.`,
  );
