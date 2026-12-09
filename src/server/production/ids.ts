import { z } from "zod";

/** True for a well-formed UUID; pages use it to answer 404 instead of throwing. */
export function isUuid(value: string) {
  return z.uuid().safeParse(value).success;
}
