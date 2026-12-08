export class StudioError extends Error {
  constructor(
    public readonly code: string,
    public readonly retryable = false,
  ) {
    super(code);
    this.name = "StudioError";
  }
}

const sensitiveKey =
  /token|secret|password|authorization|cookie|api[-_]?key|credential|email|phone|evidence|raw/i;

/** Public boundaries use allowlisted error codes, never upstream error messages. */
export function publicError(error: unknown) {
  const known = error instanceof StudioError;
  return {
    code: known ? error.code : "INTERNAL_ERROR",
    retryable: known && error.retryable,
  };
}

/** Only structured, already-minimized metadata belongs in audit logs. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        sensitiveKey.test(key) ? "[REDACTED]" : redact(entry),
      ]),
    );
  }
  if (typeof value === "string") {
    return value
      .replace(/https?:\/\/[^\s]+/gi, "[URL REDACTED]")
      .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL REDACTED]");
  }
  return value;
}
