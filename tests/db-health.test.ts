import { expect, it } from "vitest";
import { databaseFailureReason } from "../src/server/db/health";

it("distinguishes credential, TLS, network and runtime-role failures", () => {
  expect(databaseFailureReason({ code: "28P01" })).toBe("database_auth_failed");
  expect(databaseFailureReason({ code: "SELF_SIGNED_CERT_IN_CHAIN" })).toBe(
    "database_tls_failed",
  );
  expect(
    databaseFailureReason({
      message: "Connection terminated due to connection timeout",
    }),
  ).toBe("database_connection_failed");
  expect(databaseFailureReason({ code: "UNSAFE_DATABASE_ROLE" })).toBe(
    "database_role_unsafe",
  );
});
it("never reflects secret-bearing driver text or objects in the public reason", () => {
  const secret = "synthetic-private-value";
  const reason = databaseFailureReason({
    message: `postgresql://name:${secret}@example.invalid/db`,
    password: secret,
    code: "SYNTHETIC",
  });
  expect(reason).toBe("database_check_failed");
  expect(reason).not.toContain(secret);
  expect(databaseFailureReason({ cause: { code: "ENETUNREACH" } })).toBe(
    "database_connection_failed",
  );
});
