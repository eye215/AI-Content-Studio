import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newOwner, passwordMatches, readOwner } from "../src/server/auth/owner";

describe("hosted owner configuration without a persistent filesystem", () => {
  it("reads only a validated salted owner record from a server Secret", async () => {
    const password = randomBytes(24).toString("base64url"),
      owner = await newOwner(password);
    const loaded = await readOwner({
      STUDIO_OWNER_JSON: JSON.stringify(owner),
    });
    expect(loaded).toEqual(owner);
    expect(await passwordMatches(loaded!, password)).toBe(true);
  });
  it.each(["", "{", '{"password":"plaintext-must-not-appear"}'])(
    "fails closed instead of silently falling back to a local owner",
    async (value) => {
      await expect(readOwner({ STUDIO_OWNER_JSON: value })).rejects.toThrow(
        "AUTH_CONFIGURATION_INVALID",
      );
    },
  );
});
