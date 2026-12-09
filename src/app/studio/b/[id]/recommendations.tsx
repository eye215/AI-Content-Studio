"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CandidateView } from "../../../../server/production/candidates";
import { errorLabel } from "./labels";

type Data = {
  items: CandidateView[];
  total: number;
  analyzed: number;
  published: number;
};
const readinessLabel = {
  ready: "바로 제작 가능",
  review: "검토 필요",
  blocked: "제작 불가",
} as const;
const PAGE = 15;

async function call(brandId: string, body?: unknown): Promise<Data> {
  const res = await fetch(`/api/brands/${brandId}/candidates`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.code ?? "FAILED");
  return data;
}

export default function Recommendations({ brandId }: { brandId: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [readyOnly, setReadyOnly] = useState(true);
  const [byScore, setByScore] = useState(false);
  const stop = useRef(false);

  const load = useCallback(async () => {
    try {
      setData(await call(brandId));
    } catch (e) {
      setError(errorLabel((e as Error).message));
    }
  }, [brandId]);
  useEffect(() => {
    load();
  }, [load]);

  async function analyze() {
    setRunning(true);
    setError("");
    stop.current = false;
    try {
      let next = data;
      let failures = 0;
      // Each request scores one batch; keep going until all topics are scored.
      // A failed batch (free model hiccup) is retried a few times before giving up.
      while (!stop.current) {
        try {
          next = await call(brandId, { action: "analyze" });
          failures = 0;
        } catch (e) {
          if (++failures >= 3) throw e;
          await new Promise((r) => setTimeout(r, 2000 * failures));
          continue;
        }
        setData(next);
        if (next.analyzed >= next.total) break;
      }
    } catch (e) {
      setError(errorLabel((e as Error).message));
    } finally {
      setRunning(false);
    }
  }
  async function reset() {
    if (!confirm("AI 점수를 지우고 처음부터 다시 분석할까요?")) return;
    setError("");
    try {
      setData(await call(brandId, { action: "reset" }));
    } catch (e) {
      setError(errorLabel((e as Error).message));
    }
  }
  async function start(id: string) {
    setStarting(id);
    setError("");
    try {
      const res = await fetch(`/api/brands/${brandId}/candidates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", candidateId: id }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out?.error?.code ?? "FAILED");
      router.push(`/studio/b/${brandId}/c/${out.id}`);
    } catch (e) {
      setError(errorLabel((e as Error).message));
      setStarting("");
    }
  }

  if (!data)
    return (
      <section className="panel recs">
        <h2>추천 소재</h2>
        <p className="muted">{error || "불러오는 중…"}</p>
      </section>
    );
  if (!data.total) return null;

  // Serial brands (다해 episodes, Dogfoot curriculum) go in serial order by
  // default; the AI score order is one tap away.
  const serial = data.items.some((c) => c.seq !== null);
  const bySeries = serial && !byScore;
  const filtered = data.items.filter(
    (c) => !readyOnly || (c.readiness.level !== "blocked" && !c.contentId),
  );
  const list = bySeries
    ? [...filtered].sort((a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity))
    : filtered;
  const nextId = serial
    ? [...data.items]
        .filter((c) => !c.contentId && c.seq !== null)
        .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))[0]?.id
    : undefined;
  const pct = Math.round((data.analyzed / data.total) * 100);
  return (
    <section className="panel recs">
      <div className="section-top">
        <h2>추천 소재</h2>
        <span className="muted">
          분석 {data.analyzed}/{data.total}
        </span>
      </div>
      <p className="muted">
        {bySeries
          ? "연재 순서대로 보여줍니다. 아직 안 만든 가장 앞 편이 ‘다음 편’입니다. "
          : ""}
        {data.published > 0
          ? `AI 예측 점수에 실제 게시 영상 ${data.published}개의 조회수(카테고리별)를 반영해 순위를 매깁니다.`
          : "아직 게시 실적이 없어 AI 예측 점수로만 순위를 매깁니다. 영상을 게시하면 실제 조회수가 자동으로 반영됩니다."}
      </p>
      <div className="recs-actions">
        {running ? (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              stop.current = true;
            }}
          >
            분석 중… {pct}% (멈추기)
          </button>
        ) : data.analyzed < data.total ? (
          <button type="button" onClick={analyze}>
            {data.analyzed ? "남은 소재 계속 분석" : "AI로 소재 분석하기"}
          </button>
        ) : (
          <button type="button" className="secondary" onClick={reset}>
            다시 분석
          </button>
        )}
        <label className="recs-filter">
          <input
            type="checkbox"
            checked={readyOnly}
            onChange={(e) => setReadyOnly(e.target.checked)}
          />
          만들 수 있는 것만
        </label>
        {serial && (
          <label className="recs-filter">
            <input
              type="checkbox"
              checked={byScore}
              onChange={(e) => setByScore(e.target.checked)}
            />
            점수순으로 보기
          </label>
        )}
      </div>
      {running && (
        <div className="recs-progress" aria-hidden>
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      {error && <p className="form-error">{error}</p>}

      <ol className="recs-list">
        {list.slice(0, shown).map((c) => (
          <li key={c.id} className={`rec rec-${c.readiness.level}`}>
            <div className="rec-score">
              {bySeries ? (
                <>
                  {c.seq ?? "–"}
                  <small>{c.rank === null ? "편" : `${c.rank}점`}</small>
                </>
              ) : (
                (c.rank ?? "–")
              )}
              {!bySeries && c.boost !== 0 && (
                <small>
                  {c.boost > 0 ? "+" : ""}
                  {c.boost}
                </small>
              )}
            </div>
            <div className="rec-body">
              <strong>
                {c.id === nextId && <span className="rec-next">다음 편</span>}
                {c.topic}
              </strong>
              {c.arc && <span className="muted">{c.arc}</span>}
              {c.hook && c.hook !== c.topic && (
                <span className="rec-hook">제목 제안: {c.hook}</span>
              )}
              {c.reason && <span className="muted">{c.reason}</span>}
              <span className="rec-tags">
                <span className={`rec-ready rec-ready-${c.readiness.level}`}>
                  {readinessLabel[c.readiness.level]}
                </span>
                <span>{c.category}</span>
                {c.level && <span>레벨 {c.level}</span>}
                {c.readiness.notes.map((n) => (
                  <span key={n}>{n}</span>
                ))}
              </span>
            </div>
            <div className="rec-go">
              {c.contentId ? (
                <Link
                  href={`/studio/b/${brandId}/c/${c.contentId}`}
                  className="action-link secondary"
                >
                  제작 중 →
                </Link>
              ) : c.readiness.level === "blocked" ? null : (
                <button
                  type="button"
                  disabled={Boolean(starting)}
                  onClick={() => start(c.id)}
                >
                  {starting === c.id ? "여는 중…" : "이걸로 만들기"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>
      {list.length > shown && (
        <button
          type="button"
          className="secondary recs-more"
          onClick={() => setShown(shown + PAGE)}
        >
          더 보기 ({list.length - shown}개 남음)
        </button>
      )}
      {!list.length && (
        <p className="empty-copy">
          지금 만들 수 있는 소재가 없습니다. “만들 수 있는 것만”을 끄면 전체
          목록과 막힌 이유를 볼 수 있습니다.
        </p>
      )}
    </section>
  );
}
