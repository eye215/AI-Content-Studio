import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readConfig } from "../src/server/config";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* Optional local config. */
}
const config = readConfig();
const programs = ["ffmpeg", "ffprobe", "docker"].map((name) => ({
  name,
  available:
    spawnSync(name, [name === "docker" ? "--version" : "-version"], {
      shell: false,
      timeout: 5000,
      windowsHide: true,
    }).status === 0,
}));
console.log(
  JSON.stringify(
    {
      node: process.versions.node,
      database: config.database,
      localConfiguration: existsSync(".env.local"),
      tools: programs,
      publication: "unavailable_phase_1",
      paidCalls: "disabled",
      providers: {
        youtube: "unconfigured_unverified",
        instagram: "unconfigured_unverified",
        nvidia: "disabled_license_and_budget_unverified",
        remotion: "not_implemented",
      },
      mvpAcceptance: "not_met",
    },
    null,
    2,
  ),
);
