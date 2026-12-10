"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ContentSummary } from "../../../../server/production/studio";
import InstagramStats from "./instagram";
import { stateLabel } from "./labels";
import Recommendations from "./recommendations";
import References from "./references";

type Brand = {
  id: string;
  name: string;
  concept: string;
  audience: string;
  template: string;
  color: string;
  toon: boolean;
};
const placeholders: Record<string, string> = {
  explainer: "예: 도메인을 샀는데 왜 서버도 필요할까?",
  product_discovery: "예: 욕실 물때를 쉽게 없애는 실리콘 스크래퍼",
};
export default function BrandWorkspace({
  brand,
  contents,
}: {
  brand: Brand;
  contents: ContentSummary[];
}) {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/brands/${brand.id}/contents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.code ?? "FAILED");
      router.push(`/studio/b/${brand.id}/c/${data.id}`);
    } catch (e) {
      setError(`콘텐츠를 만들지 못했습니다 (${(e as Error).message}).`);
      setBusy(false);
    }
  }
  return (
    <main
      className="studio-main brand-workspace"
      style={{ ["--brand" as string]: brand.color }}
    >
      <header className="studio-header">
        <div>
          <span className="eyebrow">브랜드 작업실</span>
          <h1>{brand.name}</h1>
          <p>{brand.concept}</p>
          <p className="muted">타깃: {brand.audience}</p>
        </div>
        <Link href="/studio/brands" className="action-link secondary">
          브랜드 설정 →
        </Link>
      </header>

      {brand.toon && <References brandId={brand.id} />}
      <Recommendations brandId={brand.id} />
      <InstagramStats brandId={brand.id} />

      <section className="panel new-content">
        <h2>직접 주제 입력</h2>
        <p className="muted">
          주제를 입력하면 이 브랜드의 정책(톤·구성·영상 길이)에 맞춰 대본부터
          단계별로 제작합니다.
        </p>
        <form onSubmit={create} className="new-content-form">
          <label htmlFor="topic" className="visually-hidden">
            주제
          </label>
          <input
            id="topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder={placeholders[brand.template] ?? "주제를 입력하세요"}
            maxLength={200}
            required
            minLength={2}
          />
          <button type="submit" disabled={busy || topic.trim().length < 2}>
            {busy ? "만드는 중…" : "시작"}
          </button>
        </form>
        {error && <p className="form-error">{error}</p>}
      </section>

      <section className="overview-section">
        <div className="section-top">
          <h2>콘텐츠 ({contents.length})</h2>
        </div>
        {contents.length ? (
          <ul className="content-list">
            {contents.map((c) => (
              <li key={c.id}>
                <Link href={`/studio/b/${brand.id}/c/${c.id}`}>
                  <span className="content-title">{c.title}</span>
                  <span className={`state-chip state-${c.state}`}>
                    {stateLabel(c.state)}
                  </span>
                  <span className="muted">
                    {new Date(c.createdAt).toLocaleDateString("ko-KR")} · 버전{" "}
                    {c.versions}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-copy">
            아직 이 브랜드의 콘텐츠가 없습니다. 위에서 첫 주제를 입력하세요.
          </p>
        )}
      </section>
    </main>
  );
}
