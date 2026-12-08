import { cookies } from "next/headers";
import { getDatabase, type SqlTransaction } from "../db/database";
import { StudioError } from "../errors";
import { readOwner } from "./owner";
import {
  decodeSession,
  SESSION_COOKIE,
  type SessionIdentity,
  withSession,
} from "./session";

export async function authenticated<T>(
  fn: (tx: SqlTransaction, identity: SessionIdentity) => Promise<T>,
) {
  const owner = await readOwner();
  if (!owner) throw new StudioError("AUTH_NOT_CONFIGURED");
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  decodeSession(token, owner);
  return withSession(await getDatabase(), token, owner, fn);
}
