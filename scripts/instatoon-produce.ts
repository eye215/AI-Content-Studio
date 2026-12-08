import { readOwner } from "../src/server/auth/owner";
import { createChannel, listChannels } from "../src/server/channels";
import { getDatabase, withWorkspace } from "../src/server/db/database";
import {
  InstatoonClient,
  readInstatoonConfig,
} from "../src/server/instatoon/client";
import {
  loadPlan,
  nvidiaProduction,
  renderToon,
} from "../src/server/instatoon/production";
import { loadReviewArtifact } from "../src/server/reels/review-artifact";

try {
  process.loadEnvFile(".env.local");
} catch {}
const owner = await readOwner(),
  config = readInstatoonConfig();
if (!owner || !config) throw Error("NOT_CONFIGURED");
const identity = {
    ...owner,
    sessionId: crypto.randomUUID(),
    role: "admin" as const,
  },
  client = new InstatoonClient(config);
if (process.argv.includes("--test")) {
  console.log(
    JSON.stringify(await nvidiaProduction(client, identity, "test"), null, 2),
  );
  process.exit(0);
}
const id = process.argv[2];
if (!id) throw Error("EPISODE_ID_REQUIRED");
const plan = await loadPlan(client, identity, id),
  db = await getDatabase();
const channel = await withWorkspace(db, identity, async (tx) => {
  const found = (await listChannels(tx)).find(
    (c) => c.name === "다 잘하고 싶은데요",
  );
  if (found) return found;
  return createChannel(tx, identity, {
    name: "다 잘하고 싶은데요",
    policy: {
      concept: "다해의 실제 경험담 기반 캐릭터 인스타툰",
      audience: "일과 취미를 함께 하고 싶은 사람",
      language: "ko",
      tone: "따뜻하고 솔직한 일상 이야기",
      topics: ["일상", "직장", "연극", "뮤지컬", "보컬", "AI 개발"],
      prohibitedTopics: ["실명", "회사명", "학교", "가짜 경험담"],
      brand: {
        color: "#795548",
        font: "Noto Sans KR",
        template: "explainer",
      },
      cadence: { timezone: "Asia/Seoul", weekdays: [1], times: ["19:00"] },
      monetization: { mode: "none", disclosure: "" },
      reviewMode: "manual",
    },
  });
});
const receipt = await renderToon(plan, identity.workspaceId, channel.id);
await loadReviewArtifact(identity.workspaceId, channel.id, receipt.id);
console.log(JSON.stringify({ ...receipt, artifactVerified: true }, null, 2));
await db.close();
