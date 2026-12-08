import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../../server/auth/request";
import { StudioError } from "../../../server/errors";
import {
  INSTATOON_PROJECT,
  InstatoonClient,
  readInstatoonConfig,
  verifiedDiagnosticContract,
} from "../../../server/instatoon/client";
import ContentTypeNav from "../content-type-nav";
import Library from "./library";
import Producer from "./producer";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "인스타툰 · AI Content Studio",
  robots: { index: false, follow: false },
};
export default async function Page() {
  let configured = false,
    canTest = false,
    error = "";
  try {
    const identity = await authenticated(async (_tx, id) => id),
      config = readInstatoonConfig();
    if (config) {
      new InstatoonClient(config).authorize(identity);
      configured = true;
      canTest = identity.role === "admin";
    }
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
    error = e instanceof StudioError ? e.code : "INTERNAL_ERROR";
  }
  return (
    <main className="studio-main">
      <Link href="/studio">← 관리자</Link>
      <h1>다 잘하고 싶은데요</h1>
      <p>다해의 캐릭터 인스타툰 · 9:16 Instagram Reels</p>
      <ContentTypeNav instatoon />
      <p className="muted">
        기존 연재 순서와 캐릭터 설정을 그대로 읽습니다. 경험담을 새로 만들거나
        회차를 재편성하지 않습니다. 기존 콘티로 검수용 영상을 만들고 직접
        다운로드할 수 있습니다.
      </p>
      <div className="studio-callout">
        <strong>만든 영상부터 확인하기</strong>
        <p>제작된 MP4와 게시글은 영상 검수 화면에서 확인하고 다운로드하세요.</p>
        <Link className="action-link" href="/studio/reels">
          영상 검수·다운로드 →
        </Link>
      </div>
      <Producer
        enabled={configured}
        canWrite={canTest}
        renderEnabled={process.env.STUDIO_RUNTIME !== "cloudflare"}
      />
      <details className="archive-disclosure">
        <summary>소재 아카이브·캐릭터·원본 자료 열기</summary>
        <Library
          configured={configured}
          diagnosticsReady={canTest && verifiedDiagnosticContract !== null}
          configurationError={error}
        />
      </details>
      <details>
        <summary>연결과 데이터 보존</summary>
        <p>
          인스타툰 전용 Supabase: {INSTATOON_PROJECT}. 기존 관리자 인증·DB
          연결은 유지합니다. 이 화면은 읽기 전용이며, 비공개 버킷을 공개하거나
          기존 자료를 변경하지 않습니다.
        </p>
        <p>
          EP.00~20의 확정 순서는 변경하지 않습니다. 이미지·한글 자막·말풍선 분리
          합성과 최종 게시 승인은 제작 단계에서 연결합니다.
        </p>
      </details>
    </main>
  );
}
