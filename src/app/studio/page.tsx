import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../server/auth/request";
import { StudioError } from "../../server/errors";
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
  try {
    workspace = await authenticated(
      async (tx, identity) =>
        (
          await tx.query<{ name: string; timezone: string; paused: boolean }>(
            "SELECT name,timezone,paused FROM studio.workspaces WHERE id=$1",
            [identity.workspaceId],
          )
        ).rows[0],
    );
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
      <section className="login-card">
        <h2>관리자 인증 준비 완료</h2>
        <p>
          세션과 workspace 권한이 확인되었습니다. 채널 관리 기능은 다음 변경에서
          연결합니다.
        </p>
      </section>
    </main>
  );
}
