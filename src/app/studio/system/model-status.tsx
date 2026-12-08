"use client";
import { useEffect, useState } from "react";
import {
  type ModelTask,
  modelRoles,
  taskLabels,
} from "../../../../supabase/functions/instatoon-phase1/model-roles";

type Model = { id: string; title: string; fields: Record<string, unknown> };
export default function ModelStatus({ canTest }: { canTest: boolean }) {
  const [models, setModels] = useState<Model[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState<string | null>(null),
    [results, setResults] = useState<
      Record<string, { ok: boolean; message: string; at: string }>
    >({});
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/instatoon?view=ai_models", {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok)
          throw Error(
            "모델 설정을 읽지 못했습니다. Supabase 연결 설정을 확인하세요.",
          );
        setModels((await r.json()).rows);
        setLoading(false);
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => abort.abort();
  }, []);
  async function test(key: string, task: ModelTask) {
    setBusy(key);
    try {
      const r = await fetch("/api/instatoon/production", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", task }),
      });
      const b = await r.json();
      const ok = r.ok && b.inferenceVerified === true;
      setResults((old) => ({
        ...old,
        [key]: {
          ok,
          message: ok
            ? "실제 추론 응답 확인"
            : String(
                b.code ??
                  b.error?.code ??
                  b.reason ??
                  b.status ??
                  "추론 결과 확인 실패",
              ),
          at: new Date().toLocaleTimeString("ko-KR"),
        },
      }));
    } catch {
      setResults((old) => ({
        ...old,
        [key]: {
          ok: false,
          message: "연결 오류 · 재시도 필요",
          at: new Date().toLocaleTimeString("ko-KR"),
        },
      }));
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="overview-section">
      <h2>NVIDIA 실제 연동 상태</h2>
      <p>
        등록·무료 확인·실제 추론은 각각 다릅니다. 버튼을 누르면 선택한 모델만
        합성 입력으로 점검합니다. 유료 대체는 없습니다.
      </p>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="model-status-list">
        {modelRoles.map((m) => {
          const configured = models.find((x) => x.fields.model_id === m.model);
          const result = results[m.key];
          const task = (
            {
              lightning: "script",
              cosmos: "character_image",
              super_vl: "character_qc",
              glm: "script_backup",
              omni: "video_qc",
              bolt: "post",
              parse: "ocr",
              safety: "safety",
            } as const
          )[m.key];
          return (
            <article key={m.key}>
              <div>
                <h3>{m.label}</h3>
                <p>{m.tasks.map((t) => taskLabels[t]).join(" · ")}</p>
                <span>
                  {loading
                    ? "설정 조회 중…"
                    : configured
                      ? "DB 등록 확인"
                      : "DB 등록 확인 전"}{" "}
                  ·{" "}
                  {configured?.fields.verified_free === true
                    ? "무료 엔드포인트 확인"
                    : "무료 사용 미확인"}
                </span>
              </div>
              <div>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={
                    !canTest ||
                    busy !== null ||
                    !configured ||
                    ["cosmos", "parse", "safety"].includes(m.key) ||
                    configured.fields.verified_free !== true
                  }
                  onClick={() => test(m.key, task)}
                >
                  {busy === m.key
                    ? "점검 중…"
                    : ["cosmos", "parse", "safety"].includes(m.key)
                      ? "전용 입력 필요"
                      : "텍스트 추론 점검"}
                </button>
                <p
                  className={result && !result.ok ? "form-error" : "muted"}
                  role="status"
                >
                  {result
                    ? `${result.message} · ${result.at}`
                    : "실제 API 검증 전 · 이번 화면 기준"}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
