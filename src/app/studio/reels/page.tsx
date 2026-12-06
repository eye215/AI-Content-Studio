import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../../server/auth/request";
import { StudioError } from "../../../server/errors";
import { listReels, type Receipt } from "../../../server/reels/library";
export const dynamic = "force-dynamic";
export default async function ReelsPage() {
  let reels: Receipt[] = [];
  try {
    reels = await authenticated(async (tx, identity) => {
      const channels = await tx.query<{ id: string }>(
        "SELECT id FROM studio.channels",
      );
      return listReels(
        identity.workspaceId,
        channels.rows.map((c) => c.id),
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
      <h1>릴스 검수</h1>
      <p>
        렌더 완료는 게시 승인이 아닙니다. 상품 일치·음성·자막·광고 표시를
        재생하여 검수하세요.
      </p>
      {!reels.length && (
        <p>
          완성 영상이 없습니다. 권리가 확인된 원본과 음성을 입력해 렌더하세요.
        </p>
      )}
      {reels.map((r) => (
        <article key={r.id}>
          <h2>{r.title}</h2>
          <video
            controls
            preload="metadata"
            playsInline
            style={{ width: "100%", maxWidth: 360 }}
            src={`/api/reels/${r.channelId}/${r.id}`}
          >
            <track kind="captions" />
          </video>
          <p>{r.durationMs / 1000}초 · 검수 대기 · 게시 차단</p>
        </article>
      ))}
    </main>
  );
}
