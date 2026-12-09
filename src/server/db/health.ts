/** Never return connection strings, credentials or raw driver messages from health. */
export function databaseFailureReason(error: unknown): string {
  const value =
    error && typeof error === "object"
      ? (error as { code?: unknown; message?: unknown; cause?: unknown })
      : {};
  const code = typeof value.code === "string" ? value.code : "";
  const message = typeof value.message === "string" ? value.message : "";
  if (code === "DATABASE_NOT_CONFIGURED") return "database_not_configured";
  if (code === "UNSAFE_DATABASE_ROLE") return "database_role_unsafe";
  if (code === "28P01" || code === "28000") return "database_auth_failed";
  if (
    [
      "SELF_SIGNED_CERT_IN_CHAIN",
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
      "ERR_TLS_CERT_ALTNAME_INVALID",
    ].includes(code) ||
    /certificate|self.signed|TLS handshake/i.test(message)
  )
    return "database_tls_failed";
  if (
    [
      "ECONNREFUSED",
      "ENETUNREACH",
      "EHOSTUNREACH",
      "ETIMEDOUT",
      "ENOTFOUND",
      "EAI_AGAIN",
    ].includes(code) ||
    /connection.*timeout|timeout.*connection|socket.*closed|connection.*terminated|different request/i.test(
      message,
    )
  )
    return "database_connection_failed";
  if (["3D000", "3F000", "42P01", "42703"].includes(code))
    return "database_schema_missing";
  if (
    /INVALID_SERVER_CONFIGURATION|HOSTED_DEPLOYMENT_REQUIRES_POSTGRES|Invalid URL/i.test(
      message,
    )
  )
    return "database_configuration_invalid";
  if (value.cause && value.cause !== error)
    return databaseFailureReason(value.cause);
  return "database_check_failed";
}
