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
          <p>
            브랜드를 골라 그 브랜드 전용 작업실에서 제작합니다. 위의 브랜드
            버튼으로도 바로 이동할 수 있습니다.
          </p>
        </div>
        <Link href="/studio/reels" className="action-link secondary">
          영상 검수·다운로드 →
        </Link>
      </header>
      <section className="production-options">
        {channels.map((c) => (
          <article key={c.id}>
            <span className="production-type">브랜드 작업실</span>
            <h2>{c.name}</h2>
            <p>
              이 브랜드의 정책에 맞춰 주제 → 대본 → 장면 이미지 → 음성 → 영상
              순서로 제작합니다.
            </p>
            <Link className="action-link" href={`/studio/b/${c.id}`}>
              {c.name} 작업실 열기 →
            </Link>
          </article>
        ))}
      </section>
      <details className="panel">
        <summary>이전 도구 (유형별)</summary>
        <ul className="action-list">
          <li>
            <Link href="/studio/operations">발견.zip 소재·계정 관리 →</Link>
          </li>
          <li>
            <Link href="/studio/instatoon">다해 원본 스토리·회차 →</Link>
          </li>
          <li>
            <Link href="/studio/reels">기존 영상 검수 →</Link>
          </li>
        </ul>
      </details>
      <section className="overview-section">
        <div className="section-top">
          <h2>등록된 브랜드</h2>
          <Link href="/studio/brands">브랜드 추가·설정 →</Link>
        </div>
        {channels.length ? (
          <ul className="action-list">
            {channels.map((c) => (
              <li key={c.id}>
                <Link href={`/studio/b/${c.id}`}>
                  <span>{c.name}</span>
                  <span>작업실 →</span>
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
