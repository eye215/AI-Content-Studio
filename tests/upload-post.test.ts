import { describe, expect, it } from "vitest";
import {
  inspectUploadPost,
  uploadPostPreflight,
} from "../src/server/providers/upload-post";

const account = {
  success: true,
  plan: "Default",
  auto_upgrade_enabled: false,
  api_usage: { remaining: 10, used: 0, limit: 10, unlimited: false },
};
const profiles = {
  success: true,
  profiles: [
    {
      username: "default",
      blocked: false,
      social_accounts: {
        instagram: {
          handle: "balgyeon_zip",
          username: "test-id",
          reauth_required: false,
        },
      },
    },
  ],
};
const target = {
  profile: "default",
  handle: "balgyeon_zip",
  externalId: "test-id",
};
describe("Upload-Post read-only preflight", () => {
  it("does not equate valid connection with publication", () => {
    expect(inspectUploadPost(account, profiles, target)).toMatchObject({
      blockers: [],
      publication: "blocked",
      remaining: 10,
    });
    expect(inspectUploadPost(account, profiles).blockers).toContain(
      "STABLE_ACCOUNT_ID_UNVERIFIED",
    );
  });
  it("blocks unknown/exhausted quota, paid plan and automatic upgrades", () => {
    expect(inspectUploadPost({}, profiles, target).blockers).toContain(
      "QUOTA_UNVERIFIED",
    );
    expect(
      inspectUploadPost({ ...account, plan: "Basic" }, profiles, target)
        .blockers,
    ).toContain("FREE_PLAN_NOT_VERIFIED");
    expect(
      inspectUploadPost(
        { ...account, auto_upgrade_enabled: true },
        profiles,
        target,
      ).blockers,
    ).toContain("AUTO_UPGRADE_ENABLED");
    expect(
      inspectUploadPost(
        {
          ...account,
          api_usage: { ...account.api_usage, remaining: 0, used: 10 },
        },
        profiles,
        target,
      ).blockers,
    ).toContain("FREE_QUOTA_EXHAUSTED");
  });
  it("does not fall back to another profile or another platform", () => {
    expect(
      inspectUploadPost(account, profiles, { ...target, profile: "other" })
        .blockers,
    ).toContain("PROFILE_UNAVAILABLE");
    expect(
      inspectUploadPost(account, profiles, { ...target, externalId: "other" })
        .blockers,
    ).toContain("ACCOUNT_MISMATCH");
    expect(
      inspectUploadPost(
        account,
        {
          success: true,
          profiles: [
            {
              username: "default",
              blocked: false,
              social_accounts: { youtube: { handle: "balgyeon_zip" } },
            },
          ],
        },
        target,
      ).blockers,
    ).toContain("INSTAGRAM_NOT_CONNECTED");
  });
  it("fails before network access without credentials", async () => {
    await expect(uploadPostPreflight({})).rejects.toThrow(
      "UPLOAD_POST_CREDENTIALS_MISSING",
    );
  });
});
