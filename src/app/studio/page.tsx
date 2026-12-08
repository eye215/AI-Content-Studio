import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../server/auth/request";
import { type Channel, listChannels } from "../../server/channels";
import { StudioError } from "../../server/errors";
import ChannelManager from "./channel-manager";
import ContentTypeNav from "./content-type-nav";
import LogoutButton from "./logout-button";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "관리자 · AI Content Studio",
  robots: { index: false, follow: false },
};
export default async function StudioPage() {
  let workspace:
    | { name: string; timezone: string; paused: boolean }
    | undefined;
  let channels: Channel[] = [];
  let canWrite = false;
  try {
    const model = await authenticated(async (tx, identity) => ({
      workspace: (
        await tx.query<{ name: string; timezone: string; paused: boolean }>(
          "SELECT name,timezone,paused FROM studio.workspaces WHERE id=$1",
          [identity.workspaceId],
        )
      ).rows[0],
      channels: await listChannels(tx),
      canWrite: identity.role !== "viewer",
    }));
    ({ workspace, channels, canWrite } = model);
  } catch (error) {
    if (
      error instanceof StudioError &&
      [
        "UNAUTHENTICATED",
        "AUTH_NOT_CONFIGURED",
        "WORKSPACE_ACCESS_DENIED",
      ].includes(error.code)
    )
      redirect("/login");
    throw error;
  }
  return (
    <main className="studio-main">
      <header className="studio-header">
        <div>
          <Link href="/" className="eyebrow">
            AI CONTENT STUDIO
          </Link>
          <h1>{workspace?.name}</h1>
          <p>{workspace?.timezone} · 자동 게시 중지 · 월 외부 예산 0원</p>
        </div>
        <LogoutButton />
      </header>
      <ContentTypeNav />
      <Link href="/studio/reels">영상 보기 · 수정 요청</Link>
      <Link href="/studio/operations">소재 추천 · 계정 연결</Link>
      <ChannelManager initialChannels={channels} canWrite={canWrite} />
    </main>
  );
}
