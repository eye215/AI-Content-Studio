"use client";
import Link from "next/link";
import { useState } from "react";
import type { BrandOverview } from "../../server/dashboard";

const number = (value: string | number) =>
  Number(value).toLocaleString("ko-KR");
export default function Overview({
  brands,
  mode = "overview",
}: {
  brands: BrandOverview[];
  mode?: "overview" | "publishing" | "analytics";
}) {
  const [selected, setSelected] = useState("");
  const visible = brands.filter((b) => !selected || b.channel.id === selected);
  const sum = (
    key:
      | "contents"
      | "rendered"
      | "pending"
      | "published"
      | "failed"
      | "accounts",
  ) => visible.reduce((s, b) => s + b[key], 0);
  const measured = visible.filter((b) => b.views !== null);
  const views = measured.length
    ? measured.reduce((s, b) => s + BigInt(b.views ?? 0), 0n).toString()
    : null;
  const revenue = Object.entries(
    visible
      .flatMap((b) => b.revenue)
      .reduce<Record<string, bigint>>((all, r) => {
        all[r.currency] = (all[r.currency] ?? 0n) + BigInt(r.amount);
        return all;
      }, {}),
  );
  return (
    <>
      <div className="overview-toolbar">
        <label htmlFor="brand-filter">
          브랜드
          <select
            id="brand-filter"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">전체 브랜드</option>
            {brands.map((b) => (
              <option key={b.channel.id} value={b.channel.id}>
                {b.channel.name}
              </option>
            ))}
          </select>
        </label>
        <Link className="action-link" href="/studio/production">
          콘텐츠 만들기 <span aria-hidden="true">↗</span>
        </Link>
      </div>
      <div className="overview-stats">
        <article>
          <span>제작한 영상</span>
          <strong>
            {sum("rendered")}
            <small>개</small>
          </strong>
          <p>보관된 MP4 · 버전 포함</p>
        </article>
        <article>
          <span>검수 대기</span>
          <strong>
            {sum("pending")}
            <small>개</small>
          </strong>
          <Link href="/studio/reels">영상 검수하기 →</Link>
        </article>
        <article>
          <span>누적 조회수</span>
          <strong>{views === null ? "미수집" : number(views)}</strong>
          <p>
            {measured.length < visible.length && measured.length
              ? "일부 브랜드만 수집됨"
              : "게시물별 최근 수집값 합계"}
          </p>
        </article>
        <article>
          <span>확정 수익</span>
          <strong>
            {revenue.length
              ? revenue
                  .map(([c, n]) => `${number(n.toString())} ${c} 소액단위`)
                  .join(" / ")
              : "미수집"}
          </strong>
          <p>통화별 집계 · 추정 수익 제외</p>
        </article>
      </div>
      {mode === "publishing" && (
        <div className="studio-callout">
          <strong>현재는 직접 게시하는 단계입니다.</strong>
          <p>
            영상 검수와 다운로드를 사용할 수 있습니다. 예약·자동 게시 및 플랫폼
            계정 인증은 아직 실제 동작 검증 전입니다. 다해 EP.00~20은 직접
            게시합니다.
          </p>
        </div>
      )}
      {mode === "analytics" && (
        <div className="studio-callout">
          <strong>실제 성과를 수집한 뒤 표시합니다.</strong>
          <p>
            조회수는 게시물별 가장 최근 수집값, 수익은 확정 원장의 통화별 소액
            단위입니다. 자동 성과 수집과 AI 전략 리포트는 아직 구현되지
            않았습니다.
          </p>
        </div>
      )}
      <section className="overview-section">
        <div className="section-top">
          <h2>브랜드별 운영 현황</h2>
          <Link href="/studio/brands">브랜드 관리 →</Link>
        </div>
        {!visible.length ? (
          <div className="empty-state">
            <h3>첫 브랜드를 연결하세요</h3>
            <p>
              브랜드의 콘셉트와 제작 정책을 등록하면 이곳에서 운영 현황을 볼 수
              있습니다.
            </p>
            <Link className="action-link" href="/studio/brands">
              브랜드 추가
            </Link>
          </div>
        ) : (
          <div className="brand-overview-grid">
            {visible.map((b) => (
              <article key={b.channel.id} className="brand-overview">
                <div className="brand-overview-heading">
                  <span
                    className="brand-avatar"
                    style={{
                      background:
                        b.channel.activePolicy?.policy.brand.color ?? "#215a4e",
                    }}
                    aria-hidden="true"
                  >
                    {b.channel.name.slice(0, 1)}
                  </span>
                  <div>
                    <h3>{b.channel.name}</h3>
                    <p>
                      {b.channel.status === "active"
                        ? "운영 중"
                        : b.channel.status === "archived"
                          ? "보관됨"
                          : "준비 중"}{" "}
                      · SNS {b.accounts}개 연결
                    </p>
                  </div>
                </div>
                <p className="brand-concept">
                  {b.channel.activePolicy?.policy.concept ?? "운영 정책 미등록"}
                </p>
                <dl className="brand-numbers">
                  <div>
                    <dt>콘텐츠</dt>
                    <dd>{b.contents}</dd>
                  </div>
                  <div>
                    <dt>제작 영상</dt>
                    <dd>{b.rendered}</dd>
                  </div>
                  <div>
                    <dt>검수 대기</dt>
                    <dd>{b.pending}</dd>
                  </div>
                  <div>
                    <dt>게시 완료</dt>
                    <dd>{b.published}</dd>
                  </div>
                  <div>
                    <dt>조회수</dt>
                    <dd>{b.views === null ? "미수집" : number(b.views)}</dd>
                  </div>
                  <div>
                    <dt>수익</dt>
                    <dd>
                      {b.revenue.length
                        ? b.revenue
                            .map(
                              (r) =>
                                `${number(r.amount)} ${r.currency} 소액단위`,
                            )
                            .join(" / ")
                        : "미수집"}
                    </dd>
                  </div>
                </dl>
                {b.failed > 0 && (
                  <p className="form-error">
                    실패한 작업 {b.failed}개 · 시스템에서 확인
                  </p>
                )}
                <div className="brand-overview-actions">
                  <Link href="/studio/production">제작 공간 →</Link>
                  <Link href="/studio/reels">검수·다운로드 →</Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <div className="overview-bottom">
        <section>
          <h2>다음 할 일</h2>
          <ul className="action-list">
            <li>
              <Link href="/studio/reels">
                <span>영상 검수·다운로드</span>
                <strong>{sum("pending")}개 대기 →</strong>
              </Link>
            </li>
            <li>
              <Link href="/studio/operations">
                <span>SNS 계정 연결</span>
                <strong>{sum("accounts")}개 연결 →</strong>
              </Link>
            </li>
            <li>
              <Link href="/studio/system">
                <span>개발·AI 연동 상태</span>
                <strong>확인하기 →</strong>
              </Link>
            </li>
          </ul>
        </section>
        <section>
          <h2>데이터 기준</h2>
          <p>
            현재 로그인한 작업 공간의 실제 기록만 집계합니다. 제작 영상은 저장된
            결과 파일의 버전 수이며 게시·조회수로 환산하지 않습니다.
          </p>
          <p>
            미수집은 0과 다릅니다. 자동 게시, 수익화 및 AI 연동의 준비 상태는
            시스템 화면에서 각각 확인하세요.
          </p>
        </section>
      </div>
    </>
  );
}
