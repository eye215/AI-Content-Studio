import Link from "next/link";
import { readOwner } from "../../server/auth/owner";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "관리자 로그인 · AI Content Studio",
  robots: { index: false, follow: false },
};
export default async function LoginPage() {
  const configured = !!(await readOwner());
  return (
    <main className="login-shell">
      <section className="login-card">
        <Link href="/" className="eyebrow">
          AI CONTENT STUDIO
        </Link>
        <h1>작업 공간으로 돌아오기</h1>
        <p>채널과 제작 작업을 관리하는 비공개 공간입니다.</p>
        {configured ? (
          <LoginForm />
        ) : (
          <p role="status">
            {process.env.STUDIO_DEPLOYMENT === "hosted" ? (
              "관리자 연결 설정이 필요합니다. 운영 서버의 관리자 Secret과 데이터베이스 연결을 확인해 주세요."
            ) : (
              <>
                관리자 초기 설정이 필요합니다. 서버에서{" "}
                <code>npm run owner:init</code>을 실행하세요.
              </>
            )}
          </p>
        )}
        <p className="muted">SNS 연결과 게시 승인은 별도로 관리합니다.</p>
      </section>
    </main>
  );
}
