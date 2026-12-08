import { randomUUID } from "node:crypto";
import { readOwner } from "../src/server/auth/owner";
import { publicError, StudioError } from "../src/server/errors";
import {
  INSTATOON_PROJECT,
  InstatoonClient,
  readInstatoonConfig,
  runCatalogDiagnostics,
  tables,
} from "../src/server/instatoon/client";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* Environment can be supplied by the host. */
}
try {
  const config = readInstatoonConfig(),
    owner = await readOwner();
  if (!config) throw new StudioError("INSTATOON_NOT_CONFIGURED");
  if (!owner) throw new StudioError("AUTH_NOT_CONFIGURED");
  const identity = {
      ...owner,
      sessionId: randomUUID(),
      role: "admin" as const,
    },
    client = new InstatoonClient(config),
    counts: Record<string, number | null> = {};
  for (const table of tables)
    counts[table] = (await client.list(identity, table)).total;
  const buckets = await client.privateBuckets(identity);
  const diagnostics = process.argv.includes("--diagnostics")
    ? await runCatalogDiagnostics(client, identity)
    : { status: "not_run", inferenceVerified: false };
  console.log(
    JSON.stringify(
      {
        status:
          "allCatalogAccessible" in diagnostics &&
          !diagnostics.allCatalogAccessible
            ? "read_verified_diagnostics_partial"
            : "read_verified",
        project: INSTATOON_PROJECT,
        checkedAt: new Date().toISOString(),
        counts,
        buckets,
        diagnostics,
        dataMutations: 0,
        publishEnabled: false,
        imageGenerationEnabled: false,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.log(
    JSON.stringify({
      status: "blocked",
      error: publicError(error),
      liveVerificationComplete: false,
      dataMutations: 0,
    }),
  );
  process.exitCode = 2;
}
