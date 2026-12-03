import { readConfig } from "../server/config";
import { providerReadiness } from "../server/providers/contracts";

export const dynamic = "force-dynamic";
const repo = "https://github.com/eye215/AI-Content-Studio";
const phases = [
  ["00", "운영 기반", "검증 완료", "앱 · 데이터 격리 · 비용 및 게시 차단", 1],
  [
    "01",
    "채널과 운영 정책",
    "진행 중",
    "인증 · 두 콘셉트 · 정책 버전 · 계정 매핑",
    6,
  ],
  ["02", "소재와 권리", "대기", "소재 발견 · 실제 미디어 · 권리 증빙", 12],
  [
    "03",
    "실제 영상 제작",
    "대기",
    "대본 · 한국어 음성 · FFmpeg · Remotion · 품질 검사",
    18,
  ],
  ["04", "검수와 예약", "대기", "실제 영상 검토 · 버전 승인 · 작업 큐", 28],
  [
    "05",
    "공식 API 게시",
    "대기",
    "YouTube · Instagram · 실제 게시 ID와 URL",
    34,
  ],
  [
    "06",
    "성과와 수익",
    "대기",
    "실측 조회수 · 수익 · 비용 · 통합 대시보드",
    41,
  ],
] as const;

export default function Home() {
  const config = readConfig();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="wordmark" href="#overview">
          <span className="brand-icon">S</span>
          <span>
            Content
            <br />
            <strong>Studio</strong>
          </span>
        </a>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="페이지 탐색">
          <a href="/studio">채널 관리 →</a>
          <a href="#overview">운영 준비 상태</a>
          <a href="#integrations">연결 및 영상 엔진</a>
          <a href="#roadmap">개발 로드맵</a>
          <a href="#acceptance">MVP 인수 기준</a>
        </nav>
        <div className="sidebar-note">
          <span className="status-dot" /> 로컬 개발 기반
          <p>실제 게시와 성과 데이터는 아직 없습니다.</p>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <span>
            AI Content Studio <span className="divider">/</span> 개발 상태
          </span>
          <a href={`${repo}/issues`}>작업 46개 ↗</a>
        </header>
        <section id="overview" className="hero">
          <div>
            <p className="eyebrow">YOUR CHANNEL WORKSPACE</p>
            <h1>
              콘셉트마다,
              <br />
              하나의 작업 공간.
            </h1>
            <p className="lead">
              소재부터 제작, 승인, 게시, 성과까지.
              <br />
              완료 여부는 실제 결과를 기준으로 표시합니다.
            </p>
          </div>
          <span className="phase-badge">
            PHASE 01 <span>진행 중</span>
          </span>
        </section>
        <div className="guard-banner">
          <span aria-hidden="true">◉</span>
          <div>
            <strong>게시 OFF · 유료 호출 차단</strong>
            <p>
              승인된 실제 영상과 확인된 계정이 준비되기 전에는 게시하지
              않습니다. Facebook 자동 게시는 제외합니다.
            </p>
          </div>
        </div>
        <section className="cards" aria-label="실제 운영 상태">
          <article className="stat">
            <span>월 외부 서비스 예산</span>
            <strong>
              {config.monthlyBudgetMinor.toLocaleString("ko-KR")}{" "}
              <small>원</small>
            </strong>
            <p>유료 API 실행은 비활성</p>
          </article>
          <article className="stat">
            <span>실계정 연결</span>
            <strong>연결 전</strong>
            <p>YouTube · Instagram 인증 미완료</p>
          </article>
          <article className="stat">
            <span>실제 영상 / 게시</span>
            <strong>검증 전</strong>
            <p>생성 MP4·원격 게시 결과 없음</p>
          </article>
          <article className="stat">
            <span>조회수 / 수익</span>
            <strong>미수집</strong>
            <p>예시 수치를 성과로 표시하지 않음</p>
          </article>
        </section>
        <section id="integrations" className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">INTEGRATIONS</p>
              <h2>연결과 영상 엔진</h2>
            </div>
            <span className="muted">실계정 검증 전</span>
          </div>
          <div className="integration-grid">
            {providerReadiness().map((p) => (
              <article key={p.id} className="provider">
                <div className="provider-top">
                  <h3>{p.name}</h3>
                  <span className="tag">
                    {p.state === "unconfigured"
                      ? "미연결"
                      : p.state === "disabled"
                        ? "차단"
                        : "구현 대기"}
                  </span>
                </div>
                <p>{p.note}</p>
                <a href={`${repo}/issues/${p.issue}`}>구현 작업 보기 ↗</a>
              </article>
            ))}
          </div>
        </section>
        <section id="roadmap" className="panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">MVP · PHASE 0—6</p>
              <h2>개발 로드맵</h2>
            </div>
            <a href={`${repo}/blob/main/docs/IMPLEMENTATION_PLAN.md`}>
              기획서 ↗
            </a>
          </div>
          <ol className="phase-list">
            {phases.map(([number, title, state, detail, issue]) => (
              <li key={number}>
                <span className="phase-number">{number}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{detail}</p>
                </div>
                <a
                  href={`${repo}/issues/${issue}`}
                  className={number === "00" ? "tag tag-active" : "tag"}
                >
                  {state} ↗
                </a>
              </li>
            ))}
          </ol>
        </section>
        <section id="acceptance" className="acceptance">
          <p className="eyebrow">RELEASE GATE</p>
          <h2>화면만 완성해서는 MVP가 아닙니다.</h2>
          <ul>
            <li>서로 다른 콘셉트 2개와 권리 확인된 실제 영상 소스</li>
            <li>한국어 음성·자막이 포함된 고품질 9:16 MP4</li>
            <li>승인된 실계정 게시와 확인 가능한 게시 URL</li>
            <li>관리자 화면에서 실제 조회수 확인</li>
          </ul>
          <p className="muted">
            현재 인수 기준 미충족. Phase 0 기반 구축 단계입니다.
          </p>
        </section>
        <footer>
          로컬 우선 · 외부 유료 호출 없음 · 비공개 자산과 키는 저장소 외부에
          보관
        </footer>
      </main>
    </div>
  );
}
