import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../../server/auth/request";
import { listChannels } from "../../../server/channels";
import { StudioError } from "../../../server/errors";
export const dynamic = "force-dynamic";
export default async function Page() {
  let channels: Awaited<ReturnType<typeof listChannels>> = [];
  try {
    channels = await authenticated((tx) => listChannels(tx));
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
          <h1>콘텐츠 제작</h1>
          <p>브랜드의 콘셉트에 맞는 제작 공간을 선택하세요.</p>
        </div>
        <Link href="/studio/reels" className="action-link secondary">
          영상 검수·다운로드 →
        </Link>
      </header>
      <section className="production-options">
        <article>
          <span className="production-type">상품 소개·큐레이션</span>
          <h2>상품과 소재에서 시작</h2>
          <p>
            발견.zip을 비롯한 상품·정보 브랜드의 소재 추천, 권리 확인, 계정
            연결을 이어갑니다.
          </p>
          <Link className="action-link" href="/studio/operations">
            소재·계정 관리 →
          </Link>
          <p className="muted">
            기존 FFmpeg 제작은 CLI에서 지원합니다. 상품 영상의 웹 편집기는
            미구현입니다.
          </p>
        </article>
        <article>
          <span className="production-type">캐릭터 인스타툰</span>
          <h2>스토리를 한 편의 릴스로</h2>
          <p>
            다해의 기존 소재, 확정 회차와 캐릭터 설정을 읽고 콘티에서 검수용
            MP4를 만듭니다.
          </p>
          <Link className="action-link" href="/studio/instatoon">
            인스타툰 작업 공간 →
          </Link>
          <p className="muted">
            기본 벡터 작화 지원 · NVIDIA 이미지 생성은 오류 확인 중
          </p>
        </article>
      </section>
      <section className="overview-section">
        <div className="section-top">
          <h2>등록된 브랜드</h2>
          <Link href="/studio/brands">브랜드 추가·설정 →</Link>
        </div>
        {channels.length ? (
          <ul className="action-list">
            {channels.map((c) => (
              <li key={c.id}>
                <Link href="/studio/brands">
                  <span>{c.name}</span>
                  <span>정책·계정 확인 →</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            이 작업 공간에 등록된 브랜드가 없습니다. 기존 아카이브는 삭제되거나
            초기화되지 않습니다.
          </p>
        )}
      </section>
    </main>
  );
}
