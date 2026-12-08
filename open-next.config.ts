import { defineCloudflareConfig } from "@opennextjs/cloudflare";
// All administrative data is dynamic/no-store; no R2, cache bucket or paid image binding.
export default defineCloudflareConfig({
  incrementalCache: "dummy",
  tagCache: "dummy",
  queue: "dummy",
});
