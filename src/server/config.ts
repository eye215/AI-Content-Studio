import { z } from "zod";

const schema = z.object({
  database: z.enum(["pglite", "postgres"]).default("pglite"),
  deployment: z.enum(["local", "hosted"]).default("local"),
  monthlyBudgetMinor: z.coerce.number().int().nonnegative().default(0),
});

export function isWorkerRuntime(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  return (
    env.STUDIO_RUNTIME === "cloudflare" ||
    (typeof navigator !== "undefined" &&
      navigator.userAgent === "Cloudflare-Workers")
  );
}

export function readConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  const parsed = schema.safeParse({
    database:
      env.STUDIO_DATABASE ?? (isWorkerRuntime(env) ? "postgres" : undefined),
    deployment:
      env.STUDIO_DEPLOYMENT ?? (isWorkerRuntime(env) ? "hosted" : undefined),
    monthlyBudgetMinor: env.STUDIO_MONTHLY_BUDGET_MINOR,
  });
  if (!parsed.success) throw new Error("INVALID_SERVER_CONFIGURATION");
  if (
    parsed.data.deployment === "hosted" &&
    parsed.data.database === "pglite"
  ) {
    throw new Error("HOSTED_DEPLOYMENT_REQUIRES_POSTGRES");
  }
  return {
    ...parsed.data,
    // Phase 0 cannot publish. Flags never substitute for per-render authorization.
    publicationAvailable: false as const,
    paidCallsEnabled: false as const,
    facebookAvailable: false as const,
    remotionLicenseConfirmed: env.STUDIO_REMOTION_LICENSE_CONFIRMED === "true",
  };
}
