"use client";
import { useCallback, useEffect, useState } from "react";
import type { InstagramPost } from "../../../../server/instagram";
import type { ManualRow } from "../../../../server/manual-metrics";
import { errorLabel } from "./labels";

type Data = {
  handle: string | null;
  posts: InstagramPost[];
  linkable: { id: string; title: string }[];
};
const fmt = (n: number | undefined) =>
  n === undefined ? "–" : n.toLocaleString("ko-KR");

/** Owner-posted Instagram episodes: pull insights, link posts to episodes. */
type Manual = { rows: ManualRow[]; linkable: { id: string; title: string }[] };
const FIELDS = [
  ["views", "조회수"],
  ["likes", "좋아요"],
  ["comments", "댓글"],
  ["saved", "저장"],
  ["shares", "공유"],
] as const;

export default function InstagramStats({ brandId }: { brandId: string }) {
  const [manual, setManual] = useState<Manual | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [auto, setAuto] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/brands/${brandId}/metrics`);
    if (res.ok) setManual(await res.json());
  }, [brandId]);
  useEffect(() => {
    load();
  }, [load]);

  function pick(contentId: string) {
    const row = manual?.rows.find((r) => r.contentId === contentId);
    setForm({
      contentId,
      url: row?.url ?? "",
      ...Object.fromEntries(
        FIELDS.map(([k]) => [k, row?.metrics[k] ? String(row.metrics[k]) : ""]),
      ),
    });
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const num = (v?: string) => Number((v ?? "").replace(/[^\d]/g, "") || 0);
      const res = await fetch(`/api/brands/${brandId}/metrics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentId: form.contentId,
          url: form.url?.trim(),
          ...Object.fromEntries(FIELDS.map(([k]) => [k, num(form[k])])),
        }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok) throw new Error(out?.error?.code ?? "FAILED");
      setManual(out);
      setForm({});
    } catch (err) {
      setError(errorLabel((err as Error).message));
    } finally {
      setSaving(false);
    }
  }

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
      </div>
      <p className="muted small">
        올린 편의 숫자를 적어 두면 대시보드와 추천 순위에 반영됩니다. 숫자가
        늘면 같은 편을 다시 골라 새 숫자로 저장하세요(변화가 기록됩니다).
      </p>
      {manual && manual.rows.length > 0 && (
        <ul className="ig-list">
          {manual.rows.map((r) => (
            <li key={r.contentId}>
              <div className="ig-head">
                <strong>{r.title}</strong>
                <a href={r.url} target="_blank" rel="noreferrer">
                  게시물 보기
                </a>
              </div>
              <span className="ig-metrics">
                {FIELDS.map(
                  ([k, label]) => `${label} ${fmt(r.metrics[k])}`,
                ).join(" · ")}
              </span>
              <span className="muted small">
                {r.observedAt.slice(0, 10)} 기준 ·{" "}
                <button
                  type="button"
                  className="link-button"
                  onClick={() => pick(r.contentId)}
                >
                  숫자 업데이트
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {manual && (
        <form className="ig-form" onSubmit={save}>
          <label>
            어느 편?
            <select
              value={form.contentId ?? ""}
              onChange={(e) => pick(e.target.value)}
              required
            >
              <option value="">편 고르기…</option>
              {manual.linkable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            게시물 링크
            <input
              type="url"
              inputMode="url"
              placeholder="https://www.instagram.com/reel/…"
              value={form.url ?? ""}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
              required
            />
          </label>
          <div className="ig-numbers">
            {FIELDS.map(([k, label]) => (
              <label key={k}>
                {label}
                <input
                  inputMode="numeric"
                  value={form[k] ?? ""}
                  onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  required={k === "views"}
                />
              </label>
            ))}
          </div>
          <button type="submit" disabled={saving || !form.contentId}>
            {saving ? "저장 중…" : "저장"}
          </button>
        </form>
      )}
      <details
        open={auto}
        onToggle={(e) => setAuto((e.target as HTMLDetailsElement).open)}
      >
        <summary>자동으로 가져오기 (Meta 연결 필요)</summary>
        <button type="button" disabled={busy} onClick={() => sync()}>
          {busy ? "가져오는 중…" : "인스타에서 가져오기"}
        </button>
      </details>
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
