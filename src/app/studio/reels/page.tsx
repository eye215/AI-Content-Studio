import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../../server/auth/request";
import { StudioError } from "../../../server/errors";
import { listReels, type Receipt } from "../../../server/reels/library";
import {
  listReviews,
  type Review,
  reviewHistory,
  reviewProgress,
} from "../../../server/reels/reviews";
import ReviewCard from "./review-card";
export const dynamic = "force-dynamic";
export default async function ReelsPage() {
  let reels: Receipt[] = [];
  let reviews: Review[] = [];
  let channels: { id: string; name: string }[] = [];
  let progress: { channelId: string; approved: number }[] = [];
  let histories: Record<string, Awaited<ReturnType<typeof reviewHistory>>> = {};
  let canWrite = false;
  let canApprove = false;
  try {
    await authenticated(async (tx, identity) => {
      const result = await tx.query<{ id: string; name: string }>(
        "SELECT id,name FROM studio.channels ORDER BY created_at",
      );
      channels = result.rows;
      canWrite = identity.role !== "viewer";
      canApprove = identity.role === "admin";
      reels = await listReels(
        identity.workspaceId,
        channels.map((c) => c.id),
      );
      reviews = await listReviews(tx);
      progress = await reviewProgress(tx);
      histories = Object.fromEntries(
        await Promise.all(
          reels.map(async (r) => [
            r.id,
            await reviewHistory(tx, r.channelId, r.id),
          ]),
        ),
      );
    });
  } catch (e) {
    if (
      e instanceof StudioError &&
      [
        "UNAUTHENTICATED",
        "AUTH_NOT_CONFIGURED",
        "WORKSPACE_ACCESS_DENIED",
      ].includes(e.code)
    )
      redirect("/login");
    throw e;
  }
  return (
    <main className="studio-main">
      <Link href="/studio">← 관리자</Link>
      <h1>영상 확인하기</h1>
      <p>
        보고, 마음에 안 들면 수정 요청, 괜찮으면 승인. 처음 3개는 함께 맞춰가요.
      </p>
      {channels.map((c) => (
        <p key={c.id}>
          <strong>{c.name}</strong> · 처음 3개 중{" "}
          {progress.find((p) => p.channelId === c.id)?.approved ?? 0}개 승인
        </p>
      ))}
      <p>
        3개를 승인해도 자동으로 게시되지 않아요. 지금은 모든 영상을 직접
        확인하는 모드예요.
      </p>
      {!reels.length && (
        <p>아직 확인할 영상이 없어요. 첫 영상이 완성되면 여기에 나타나요.</p>
      )}
      {reels.map((r) => (
        <ReviewCard
          key={r.id}
          reel={r}
          review={reviews.find(
            (v) => v.renderKey === r.id && v.channelId === r.channelId,
          )}
          history={histories[r.id] ?? []}
          canWrite={canWrite}
          canApprove={canApprove}
        />
      ))}
    </main>
  );
}
