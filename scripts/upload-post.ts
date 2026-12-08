import { StudioError } from "../src/server/errors";
import { uploadPostPreflight } from "../src/server/providers/upload-post";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* Environment can be injected. */
}
try {
  const result = await uploadPostPreflight();
  console.log(JSON.stringify(result, null, 2));
  if (result.blockers.length) process.exitCode = 1;
} catch (e) {
  console.error(
    JSON.stringify({
      publication: "blocked",
      blockers: [e instanceof StudioError ? e.code : "PREFLIGHT_FAILED"],
    }),
  );
  process.exitCode = 1;
}
