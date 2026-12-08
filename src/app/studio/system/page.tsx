import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../../server/auth/request";
import { StudioError } from "../../../server/errors";
import ModelStatus from "./model-status";
export const dynamic = "force-dynamic";
const capabilities = [
  [
    "브랜드·정책 관리",
    "구현 완료",
    "브랜드 생성, 정책 버전, 작업 공간 격리",
    "/studio/brands",
  ],
  [
    "소재·계정 연결",
    "구현 완료",
    "기존 소재 추천과 계정 매핑. 외부 계정 인증은 별도 검증 필요",
    "/studio/operations",
  ],
  [
    "다해 아카이브",
    "실제 API 연동 검증 완료",
    "기존 Supabase 자료 조회. 현재 배포 환경 연결은 별도 확인",
    "/studio/instatoon",
  ],
  [
    "대본·콘티 AI",
    "실제 결과물 생성 완료",
    "Lightning으로 EP.00–02 초안 생성. 작화·최종 검수와 구분",
    "/studio/instatoon",
  ],
  [
    "NVIDIA 이미지 생성",
    "오류 발생",
    "Cosmos 실제 엔드포인트 404 확인. 유료 모델로 대체하지 않음",
    "#models",
  ],
  [
    "FFmpeg·MP4 다운로드",
    "실제 결과물 생성 완료",
    "Node 실행 환경에서 검수용 벡터 영상 생성. Cloudflare Worker에서 FFmpeg 실행 불가",
    "/studio/reels",
  ],
  [
    "영상 검수·승인",
    "구현 완료",
    "영상 버전별 수정 요청과 승인. AI 검사 통과는 최종 승인과 다름",
    "/studio/reels",
  ],
  [
    "예약·자동 게시",
    "미구현",
    "실제 게시 API 실행 미구현. EP.00–20 직접 게시",
    "/studio/publishing",
  ],
  [
    "성과·수익 수집",
    "미구현",
    "기존 원장 집계 UI 지원. 자동 수집과 AI 전략 리포트 미구현",
    "/studio/analytics",
  ],
];
export default async function Page() {
  let canTest = false;
  try {
    canTest = await authenticated(async (_tx, id) => id.role === "admin");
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
      <header className="studio-header">
        <div>
          <h1>시스템 상태</h1>
          <p>코드, 실제 연동, 생성 결과와 배포를 나눠 확인합니다.</p>
        </div>
      </header>
      <div className="studio-callout">
        <strong>현재 실행 환경의 상태를 확인하세요</strong>
        <p>
          코드 구현 완료가 운영 검증 완료를 뜻하지 않습니다. 자동 테스트 결과는
          GitHub Checks에서 확인하고, API 추론은 아래에서 직접 점검할 수
          있습니다.
        </p>
        <div className="review-actions">
          <a href="/api/health">서버·DB 상태 보기 →</a>
          <a href="/api/version">배포 버전 보기 →</a>
          <a href="https://github.com/eye215/AI-Content-Studio/actions">
            자동 테스트 결과 →
          </a>
        </div>
      </div>
      <section className="overview-section">
        <div className="section-top">
          <h2>기능별 개발 현황</h2>
          <span className="muted">코드 조사 기준 · 2026.12.08</span>
        </div>
        <div className="capability-list">
          {capabilities.map(([name, state, note, href]) => (
            <article key={name}>
              <div>
                <h3>{name}</h3>
                <p>{note}</p>
              </div>
              <Link
                href={href}
                className={
                  state === "오류 발생" ? "state-error" : "state-label"
                }
              >
                {state} →
              </Link>
            </article>
          ))}
        </div>
      </section>
      <div id="models">
        <ModelStatus canTest={canTest} />
      </div>
    </main>
  );
}
