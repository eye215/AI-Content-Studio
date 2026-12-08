import { createGateway } from "./handler.ts";
import { createInferenceCheck } from "./inference-check.ts";

// Deployment replaces the pin with SHA-256 of a random private server token. This is not a model API key.
// The token itself is never embedded in function source or committed.
Deno.serve(
  createGateway({
    tokenHash: "__DEPLOYMENT_PIN__",
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
    production: createInferenceCheck({
      serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
      getSecret: (name) => Deno.env.get(name),
    }),
  }),
);
