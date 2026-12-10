"use client";
import { useState } from "react";
import type { InstagramPost } from "../../../../server/instagram";
import { errorLabel } from "./labels";

type Data = {
  handle: string | null;
  posts: InstagramPost[];
  linkable: { id: string; title: string }[];
};
const fmt = (n: number | undefined) =>
  n === undefined ? "–" : n.toLocaleString("ko-KR");

/** Owner-posted Instagram episodes: pull insights, link posts to episodes. */
export default function InstagramStats({ brandId }: { brandId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function sync(link?: { postId: string; contentId: string }) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/brands/${brandId}/instagram`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(link ? { link } : {}),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok) throw new Error(out?.error?.code ?? "FAILED");
      setData(out);
    } catch (e) {
      setError(errorLabel((e as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel ig-stats">
      <div className="section-top">
        <h2>인스타 성과</h2>
        <button type="button" disabled={busy} onClick={() => sync()}>
          {busy ? "가져오는 중…" : data ? "새로고침" : "인스타에서 가져오기"}
        </button>
      </div>
      <p className="muted small">
        직접 올린 게시물의 조회수·좋아요를 가져와 해당 편과 연결합니다. 캡션에
        “EP.04”처럼 편 번호가 있으면 자동 연결되고, 매일 자동으로도 갱신됩니다.
        이 정보는 추천 순위에도 반영됩니다.
      </p>
      {error && <p className="form-error">{error}</p>}
      {data && (
        <>
          {data.handle && <p className="muted">@{data.handle}</p>}
          <ul className="ig-list">
            {data.posts.map((p) => (
              <li key={p.id}>
                <div className="ig-head">
                  <strong>{p.contentTitle ?? "연결 안 됨"}</strong>
                  {p.permalink && (
                    <a href={p.permalink} target="_blank" rel="noreferrer">
                      게시물 보기
                    </a>
                  )}
                </div>
                <span className="muted small">
                  {p.postedAt?.slice(0, 10)} · {p.caption || "(캡션 없음)"}
                </span>
                <span className="ig-metrics">
                  조회 {fmt(p.metrics.views ?? p.metrics.reach)} · 좋아요{" "}
                  {fmt(p.metrics.likes)} · 댓글 {fmt(p.metrics.comments)} · 저장{" "}
                  {fmt(p.metrics.saved)} · 공유 {fmt(p.metrics.shares)}
                </span>
                {!p.contentId && data.linkable.length > 0 && (
                  <select
                    defaultValue=""
                    disabled={busy}
                    onChange={(e) =>
                      e.target.value &&
                      sync({ postId: p.id, contentId: e.target.value })
                    }
                  >
                    <option value="">어느 편인지 고르기…</option>
                    {data.linkable.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
