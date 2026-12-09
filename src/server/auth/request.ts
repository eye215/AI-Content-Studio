import { cookies } from "next/headers";
import { type SqlTransaction, withDatabase } from "../db/database";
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
  return withDatabase((db) => withSession(db, token, owner, fn));
}
