"use client";
import { useEffect, useState } from "react";
import type {
  InstatoonPage,
  InstatoonRecord,
  InstatoonTable,
} from "../../../server/instatoon/client";

const views: { key: InstatoonTable; label: string }[] = [
  { key: "story_archive", label: "소재 아카이브" },
  { key: "episode_candidates", label: "회차 후보" },
  { key: "episodes", label: "등록 에피소드" },
  { key: "scenes", label: "콘티" },
  { key: "characters", label: "캐릭터 설정" },
  { key: "character_assets", label: "캐릭터 자산 정보" },
  { key: "story_sources", label: "원본 소재" },
  { key: "ai_models", label: "NVIDIA 모델" },
];
const errors: Record<string, string> = {
  INSTATOON_NOT_CONFIGURED: "인스타툰 전용 서버 연결 설정이 필요합니다.",
  INSTATOON_ACCESS_DENIED:
    "Supabase 접근 권한을 확인해 주세요. 자료가 없는 상태로 처리하지 않았습니다.",
  INSTATOON_SCHEMA_UNVERIFIED:
    "실제 테이블 구조를 확인하지 못했습니다. 기존 테이블을 수정하지 않았습니다.",
  INSTATOON_DIAGNOSTICS_UNVERIFIED:
    "배포된 NVIDIA 진단 함수의 요청·응답과 무료 호출 경로를 먼저 확인해야 합니다.",
  INSTATOON_DIAGNOSTICS_LIMIT:
    "단건 점검 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.",
  INSTATOON_MODEL_NOT_APPROVED:
    "이 모델은 일관성·호출 검증 전이므로 활성화하지 않습니다.",
  INSTATOON_SEARCH_UNAVAILABLE:
    "이 테이블에는 검색할 제목 컬럼이 확인되지 않았습니다.",
  UNAUTHENTICATED: "로그인 세션을 다시 확인해 주세요.",
  WORKSPACE_ACCESS_DENIED:
    "이 작업 공간에는 인스타툰 데이터 접근이 허용되지 않았습니다.",
};
function message(code: string) {
  return (
    errors[code] ??
    "연동 요청을 완료하지 못했습니다. 유료 모델로 전환하거나 기존 데이터를 변경하지 않았습니다."
  );
}
function Details({ record }: { record: InstatoonRecord }) {
  return (
    <section className="instatoon-detail" aria-label="선택한 자료">
      <h2>{record.title}</h2>
      <dl>
        {Object.entries(record.fields).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>
              {typeof value === "string" ? (
                value
              ) : (
                <pre>{JSON.stringify(value, null, 2)}</pre>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
export default function Library({
  configured,
  diagnosticsReady,
  configurationError,
}: {
  configured: boolean;
  diagnosticsReady: boolean;
  configurationError: string;
}) {
  const [view, setView] = useState<InstatoonTable>("story_archive"),
    [page, setPage] = useState(0),
    [draft, setDraft] = useState(""),
    [search, setSearch] = useState(""),
    [data, setData] = useState<InstatoonPage | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [receipt, setReceipt] = useState(""),
    [testing, setTesting] = useState(false);
  useEffect(() => {
    if (!configured) return;
    const controller = new AbortController();
    setBusy(true);
    setError("");
    setData(null);
    setSelected(null);
    const params = new URLSearchParams({ view, page: String(page), q: search });
    fetch(`/api/instatoon?${params}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw Error(body.error?.code ?? "INTERNAL_ERROR");
        return body as InstatoonPage;
      })
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e.message));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [configured, view, page, search]);
  async function diagnose() {
    setTesting(true);
    setReceipt("");
    try {
      const response = await fetch("/api/instatoon/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "catalog" }),
      });
      const value = await response.json();
      if (!response.ok) throw Error(value.error?.code ?? "INTERNAL_ERROR");
      const labels: Record<string, string> = {
        catalog_accessible: "카탈로그 접근 성공",
        missing_secret: "Secret 없음",
        catalog_error: "카탈로그 접근 실패",
        connection_error: "연결 실패",
      };
      setReceipt(
        `${value.results.map((r: { model: string; status: string; http_status?: number }) => `${r.model} · ${labels[r.status] ?? "확인 실패"}${r.http_status ? ` (${r.http_status})` : ""}`).join("\n")}\n${value.elapsedMs}ms · ${value.checkedAt}\n추론·요금·작화 일관성 검증은 별도입니다.`,
      );
    } catch (e) {
      setReceipt(message(e instanceof Error ? e.message : "INTERNAL_ERROR"));
    } finally {
      setTesting(false);
    }
  }
  const record = data?.rows.find((r) => r.id === selected);
  return (
    <section aria-label="인스타툰 제작 자료">
      <fieldset className="instatoon-tabs">
        <legend>자료 종류</legend>
        {views.map((v) => (
          <button
            type="button"
            key={v.key}
            className={view === v.key ? "" : "secondary-button"}
            aria-pressed={view === v.key}
            onClick={() => {
              setView(v.key);
              setPage(0);
              setSearch("");
              setDraft("");
              setReceipt("");
            }}
          >
            {v.label}
          </button>
        ))}
      </fieldset>
      {!configured ? (
        <div className="notice" role="status">
          <h2>실제 데이터 연결 대기</h2>
          <p>
            {configurationError
              ? message(configurationError)
              : "인스타툰 전용 Supabase 서버 설정과 작업 공간 연결을 완료하면 기존 자료를 조회합니다. 가짜 소재나 수치를 채우지 않습니다."}
          </p>
          <p>
            서버 비공개 환경에 INSTATOON_SUPABASE_SERVER_KEY와
            INSTATOON_WORKSPACE_ID를 설정합니다. 키를 이 화면이나 채팅에
            입력하지 마세요.
          </p>
        </div>
      ) : (
        <>
          <form
            className="instatoon-search"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(0);
              setSearch(draft.trim());
            }}
          >
            <label>
              제목 검색
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={100}
                disabled={busy || data?.searchColumn === null}
              />
            </label>
            <button
              type="submit"
              disabled={busy || data?.searchColumn === null}
            >
              검색
            </button>
          </form>
          {busy && (
            <p role="status">Supabase의 실제 자료를 조회하고 있습니다…</p>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {data && (
            <>
              <p role="status">
                {data.total === null
                  ? "전체 개수 확인 불가"
                  : `조회 결과 ${data.total}개`}{" "}
                · {page + 1}페이지 · 읽기 전용
              </p>
              <div className="instatoon-grid">
                <div className="instatoon-list">
                  {data.rows.length === 0 ? (
                    <p>검색 조건에 맞는 자료가 없습니다.</p>
                  ) : (
                    data.rows.map((row) => (
                      <div className="instatoon-item" key={row.id}>
                        <button
                          type="button"
                          className="secondary-button"
                          aria-pressed={selected === row.id}
                          onClick={() => setSelected(row.id)}
                        >
                          {row.title}
                        </button>
                      </div>
                    ))
                  )}
                </div>
                {record ? (
                  <Details record={record} />
                ) : (
                  <p className="muted">
                    자료를 선택하면 기존 원문과 설정을 확인할 수 있습니다.
                  </p>
                )}
              </div>
              <nav className="instatoon-pagination" aria-label="자료 페이지">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setPage((p) => p - 1)}
                  disabled={page === 0 || busy}
                >
                  이전
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={
                    busy ||
                    (data.total !== null
                      ? (page + 1) * data.pageSize >= data.total
                      : data.rows.length < data.pageSize)
                  }
                >
                  다음
                </button>
              </nav>
            </>
          )}
        </>
      )}
      {view === "ai_models" && (
        <aside className="notice">
          <p>
            등록 정보와 카탈로그 접근·실제 추론 성공은 구분합니다. 기존
            nvidia-diagnostics를 사용해 등록된 8개 키의 카탈로그 접근을
            검사합니다. 실패 시 다른 모델로 자동 전환하지 않습니다.
          </p>
          {!diagnosticsReady && (
            <p>
              연결된 작업 공간의 관리자만 카탈로그 점검을 실행할 수 있습니다.
            </p>
          )}
          <button
            type="button"
            disabled={!configured || !diagnosticsReady || testing}
            onClick={() => diagnose()}
          >
            등록키 카탈로그 연결 점검
          </button>
          <p>
            이미지 생성은 캐릭터 일관성 테스트 전까지 비활성입니다. 카탈로그
            성공으로 모델을 활성화하거나 무료 추론으로 판정하지 않습니다.
          </p>
          <pre className="instatoon-diagnostic-results" role="status">
            {receipt}
          </pre>
        </aside>
      )}
    </section>
  );
}
