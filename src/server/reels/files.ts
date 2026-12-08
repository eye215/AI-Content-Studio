import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { StudioError } from "../errors";
export async function privateFile(root: string, path: string) {
  const base = await realpath(root);
  const full = await realpath(resolve(base, path));
  const rel = relative(base, full);
  if (rel.startsWith("..") || isAbsolute(rel) || !(await stat(full)).isFile())
    throw new StudioError("MEDIA_PATH_REJECTED");
  return full;
}
