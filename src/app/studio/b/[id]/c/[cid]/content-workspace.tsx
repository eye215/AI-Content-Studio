"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { ContentDetail } from "../../../../../../server/production/studio";
import { errorLabel, stateLabel } from "../../labels";

type Brand = { id: string; name: string; template: string };
type Scene = {
  narration: string;
  caption: string;
  visual: string;
  badge: string;
};
type Step = "script" | "images" | "voice" | "video" | "approve";

export default function ContentWorkspace({
  initial,
  brand,
}: {
  initial: ContentDetail;
  brand: Brand;
}) {
  const [detail, setDetail] = useState(initial);
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{
    title: string;
    scenes: Scene[];
  } | null>(null);
  const [revise, setRevise] = useState("");
  const [fixing, setFixing] = useState<{ scene: number; text: string } | null>(
    null,
  );
  const id = detail.content.id;
  const latest = detail.latest;
  const script = latest?.script ?? null;
  const images = latest?.timeline.images ?? {};
  const voice = latest?.timeline.voice;
  // Instatoon episodes: speech bubbles + background music, no narration.
  const bubbles = !!script && script.scenes.every((s) => !s.narration);
  const audioReady = bubbles || !!voice;
  const render = detail.renders.find((r) => r.versionId === latest?.id) ?? null;
  const lastGood = detail.renders.find((r) => r.status === "succeeded") ?? null;
  const sceneCount = script?.scenes.length ?? 0;
  const imagesDone =
    sceneCount > 0 && script!.scenes.every((_, i) => images[String(i + 1)]);

  const run = useCallback(
    async (body: Record<string, unknown>, label: string) => {
      setBusy(label);
      setError("");
      try {
        const res = await fetch(`/api/contents/${id}/steps`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error?.code ?? "FAILED");
        setDetail(data as ContentDetail);
        return true;
      } catch (e) {
        setError(errorLabel((e as Error).message));
        return false;
      } finally {
        setBusy("");
      }
    },
    [id],
  );
  const [copied, setCopied] = useState<number | null>(null);
  /** Copies a ready-to-paste drawing request for the ChatGPT app. */
  async function copyPrompt(n: number, s: Scene) {
    const text = [
      `${n}번 장면을 세로 9:16 이미지 한 장으로 그려줘.`,
      "첨부한 캐릭터 보드의 캐릭터와 그림체를 그대로 유지해줘.",
      `장면: ${s.visual}`,
      `이 장면의 대사: "${s.caption}" (대사·말풍선은 영상에서 따로 넣으니 그림에 넣지 마)`,
      "이미지 안에 글자·말풍선·로고는 넣지 마.",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(n);
      setTimeout(() => setCopied((c) => (c === n ? null : c)), 2000);
    } catch {
      window.prompt("아래 내용을 길게 눌러 복사하세요", text);
    }
  }

  /** One message for ChatGPT: every panel, drawn one image at a time. */
  async function copyAllPrompts() {
    if (!script) return;
    const text = [
      `첨부한 캐릭터 보드의 캐릭터(얼굴·머리·체형·그림체)를 그대로 유지해서, 아래 ${script.scenes.length}컷을 세로 9:16 이미지로 한 장씩 차례대로 그려줘.`,
      "모든 컷에 같은 캐릭터 한 명만 나오고, 이미지 안에 글자·말풍선·로고는 넣지 마(대사는 영상에서 따로 넣어).",
      "한 번에 한 장씩 그려 주고, 내가 '다음'이라고 하면 다음 컷을 그려줘.",
      "",
      ...script.scenes.map(
        (s, i) =>
          `${i + 1}컷${s.badge ? ` [${s.badge}]` : ""}: ${s.visual}\n   (대사: ${s.caption})`,
      ),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(0);
      setTimeout(() => setCopied((c) => (c === 0 ? null : c)), 2000);
    } catch {
      window.prompt("아래 내용을 길게 눌러 복사하세요", text);
    }
  }
  /** Several photos at once → scenes 1, 2, 3… in the order they were picked. */
  async function uploadAll(files: FileList | null) {
    if (!files?.length || !script) return;
    const list = Array.from(files).slice(0, script.scenes.length);
    for (let i = 0; i < list.length; i++) {
      const ok = await uploadScene(i + 1, list[i]);
      if (!ok) break;
    }
  }

  async function uploadScene(n: number, file: File | undefined) {
    if (!file) return false;
    setBusy(`image-${n}`);
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch(`/api/contents/${id}/scenes/${n}`, {
        method: "POST",
        body,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.code ?? "FAILED");
      setDetail(data as ContentDetail);
      return true;
    } catch (e) {
      setError(errorLabel((e as Error).message));
      return false;
    } finally {
      setBusy("");
    }
  }
  async function generateMissingImages() {
    if (!script) return;
    for (let n = 1; n <= script.scenes.length; n++) {
      if (images[String(n)]) continue;
      const ok = await run({ action: "image", scene: n }, `image-${n}`);
      if (!ok) break;
    }
  }
  // Poll while a render is queued or running.
  const pending = render && ["queued", "running"].includes(render.status);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/contents/${id}`);
      if (res.ok) setDetail(await res.json());
    }, 15_000);
    return () => clearInterval(timer);
  }, [pending, id]);

  const steps: { key: Step; label: string; done: boolean }[] = [
    { key: "script", label: "대본", done: !!script },
    { key: "images", label: "이미지", done: imagesDone },
    {
      key: "voice",
      label: bubbles ? "음악" : "음성",
      done: audioReady,
    },
    { key: "video", label: "영상", done: render?.status === "succeeded" },
    {
      key: "approve",
      label: "승인",
      done: detail.content.state === "approved",
    },
  ];

  return (
    <main className="studio-main production-workspace">
      <header className="studio-header">
        <div>
          <Link href={`/studio/b/${brand.id}`} className="back-link">
            ← {brand.name}
          </Link>
          <h1>{script?.title ?? detail.content.title}</h1>
          <p>
            <span className={`state-chip state-${detail.content.state}`}>
              {stateLabel(detail.content.state)}
            </span>{" "}
            {latest && <span className="muted">버전 {latest.version}</span>}
          </p>
        </div>
      </header>

      <ol className="stepper" aria-label="제작 단계">
        {steps.map((s, i) => (
          <li key={s.key} data-done={s.done || undefined}>
            <span>{s.done ? "✓" : i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {/* 1. Script */}
      <section className="panel step-panel">
        <div className="section-top">
          <h2>1. 대본</h2>
          <div className="step-actions">
            {script && !editing && (
              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  setEditing({
                    title: script.title,
                    scenes: script.scenes.map((s) => ({ ...s })),
                  })
                }
              >
                직접 수정
              </button>
            )}
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                if (
                  script &&
                  !confirm(
                    "대본을 새로 만들면 이미지·음성도 다시 만들어야 합니다. 계속할까요?",
                  )
                )
                  return;
                run({ action: "script" }, "script");
              }}
            >
              {busy === "script"
                ? "대본 작성 중… (최대 1분)"
                : script
                  ? "다시 생성"
                  : "대본 생성"}
            </button>
          </div>
        </div>
        {!script && <p className="muted">주제: {detail.content.title}</p>}
        {script && !editing && (
          <>
            {script.episode ? (
              <p>
                <span className="ep-pill">
                  EP.{String(script.episode).padStart(2, "0")}
                </span>
              </p>
            ) : null}
            {script.hookKeyword && (
              <p>
                {bubbles ? "강조 단어" : "훅 키워드"}:{" "}
                <mark>{script.hookKeyword}</mark>
              </p>
            )}
            <ol className="scene-list">
              {script.scenes.map((s, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: scenes are identified by position (scene number)
                <li key={`${i}-${s.caption}`}>
                  {s.badge && <span className="scene-badge">{s.badge}</span>}
                  <strong>{bubbles ? `“${s.caption}”` : s.caption}</strong>
                  {s.narration && <p>{s.narration}</p>}
                </li>
              ))}
            </ol>
            <details>
              <summary>
                게시글·해시태그{script.quiz.length ? "·퀴즈" : ""}·출처
              </summary>
              <p className="pre-line">{script.post.caption}</p>
              <p className="muted">{script.post.hashtags.join(" ")}</p>
              {script.quiz.length > 0 && (
                <ol>
                  {script.quiz.map((q) => (
                    <li key={q.q}>
                      {q.q}
                      <ul>
                        {q.choices.map((c, ci) => (
                          <li key={c}>
                            {ci + 1 === q.answer ? "✅ " : ""}
                            {c}
                          </li>
                        ))}
                      </ul>
                      <p className="muted">{q.explain}</p>
                    </li>
                  ))}
                </ol>
              )}
              {script.sources.length > 0 && (
                <ul>
                  {script.sources.map((u) => (
                    <li key={u} className="break">
                      {u}
                    </li>
                  ))}
                </ul>
              )}
              <p className="muted">
                출처 URL은 AI가 제안한 것으로, 게시 전에 직접 확인이 필요합니다.
              </p>
            </details>
            <form
              className="revise-box"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await run({ action: "revise", instruction: revise }, "revise")
                )
                  setRevise("");
              }}
            >
              <label htmlFor="revise">AI에게 대본 수정 요청</label>
              <textarea
                id="revise"
                rows={2}
                maxLength={500}
                value={revise}
                onChange={(e) => setRevise(e.target.value)}
                placeholder="예: 2번 장면을 더 웃기게, 마지막에 다음 화 예고 한 줄 추가"
              />
              <button
                type="submit"
                disabled={!!busy || revise.trim().length < 2}
              >
                {busy === "revise" ? "수정 중… (최대 1분)" : "수정본 만들기"}
              </button>
              <p className="muted small">
                요청과 관계없는 장면은 그대로 두고 새 버전으로 저장합니다. 그림
                설명이 바뀐 장면은 이미지를, 내레이션이 바뀌면 음성을 다시
                만들어야 합니다.
              </p>
            </form>
          </>
        )}
        {editing && (
          <form
            className="studio-form script-editor"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run({ action: "edit", ...editing }, "edit"))
                setEditing(null);
            }}
          >
            <label>
              제목
              <input
                value={editing.title}
                onChange={(e) =>
                  setEditing({ ...editing, title: e.target.value })
                }
                maxLength={120}
              />
            </label>
            {editing.scenes.map((s, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: scenes are identified by position (scene number)
              <fieldset key={i}>
                <legend>장면 {i + 1}</legend>
                {bubbles && (
                  <label>
                    시간·장소 배지
                    <input
                      value={s.badge ?? ""}
                      maxLength={24}
                      placeholder="예: PM 07:00 / 초등학교 4학년"
                      onChange={(e) => {
                        const scenes = [...editing.scenes];
                        scenes[i] = { ...s, badge: e.target.value };
                        setEditing({ ...editing, scenes });
                      }}
                    />
                  </label>
                )}
                <label>
                  {bubbles ? "말풍선 대사" : "화면 문구"}
                  <input
                    value={s.caption}
                    maxLength={80}
                    onChange={(e) => {
                      const scenes = [...editing.scenes];
                      scenes[i] = { ...s, caption: e.target.value };
                      setEditing({ ...editing, scenes });
                    }}
                  />
                </label>
                {!bubbles && (
                  <label>
                    내레이션
                    <textarea
                      value={s.narration}
                      maxLength={600}
                      rows={3}
                      onChange={(e) => {
                        const scenes = [...editing.scenes];
                        scenes[i] = { ...s, narration: e.target.value };
                        setEditing({ ...editing, scenes });
                      }}
                    />
                  </label>
                )}
                <details>
                  <summary>이미지 프롬프트(영어)</summary>
                  <textarea
                    value={s.visual}
                    maxLength={1200}
                    rows={3}
                    onChange={(e) => {
                      const scenes = [...editing.scenes];
                      scenes[i] = { ...s, visual: e.target.value };
                      setEditing({ ...editing, scenes });
                    }}
                  />
                </details>
              </fieldset>
            ))}
            <p className="muted">
              내레이션을 바꾸면 음성을, 이미지 프롬프트를 바꾸면 해당 장면
              이미지를 다시 만들어야 합니다.
            </p>
            <div className="step-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setEditing(null)}
              >
                취소
              </button>
              <button type="submit" disabled={!!busy}>
                {busy === "edit" ? "저장 중…" : "새 버전으로 저장"}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 2. Scene images */}
      <section className="panel step-panel" aria-disabled={!script}>
        <div className="section-top">
          <h2>2. 장면 이미지</h2>
          {script && !imagesDone && (
            <button
              type="button"
              disabled={!!busy}
              onClick={generateMissingImages}
            >
              {busy.startsWith("image")
                ? `생성 중… (장면 ${busy.slice(6)})`
                : "빈 장면 모두 생성"}
            </button>
          )}
        </div>
        {script && (
          <div className="scene-actions bulk-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={copyAllPrompts}
            >
              {copied === 0
                ? "복사됨 ✓"
                : `${script.scenes.length}컷 요청문 한 번에 복사`}
            </button>
            <label
              className={`secondary-button upload-button${busy ? " is-busy" : ""}`}
            >
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={!!busy}
                onChange={(e) => {
                  uploadAll(e.target.files);
                  e.target.value = "";
                }}
              />
              {busy.startsWith("image")
                ? `올리는 중… (장면 ${busy.slice(6)})`
                : "사진 여러 장 한 번에 올리기"}
            </label>
          </div>
        )}
        {script && (
          <p className="muted small">
            한 번에 올리기: 사진 앱에서 1컷부터 순서대로 골라 주세요. 고른
            순서대로 1번, 2번… 장면에 들어갑니다.
          </p>
        )}
        {!script ? (
          <p className="muted">대본을 먼저 만들어 주세요.</p>
        ) : (
          <ul className="scene-grid">
            {script.scenes.map((s, i) => {
              const asset = images[String(i + 1)];
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: scenes are identified by position (scene number)
                <li key={`${i}-${s.caption}`}>
                  <div className="scene-frame">
                    {asset ? (
                      // biome-ignore lint/performance/noImgElement: private authenticated media
                      <img
                        src={`/api/media/${asset}`}
                        alt={`장면 ${i + 1}: ${s.caption}`}
                        loading="lazy"
                      />
                    ) : (
                      <span className="muted">
                        {busy === `image-${i + 1}` ? "생성 중…" : "이미지 없음"}
                      </span>
                    )}
                  </div>
                  <p>
                    <strong>{i + 1}.</strong> {s.caption}
                  </p>
                  <div className="scene-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={!!busy}
                      onClick={() =>
                        run({ action: "image", scene: i + 1 }, `image-${i + 1}`)
                      }
                    >
                      {asset ? "재생성" : "생성"}
                    </button>
                    <label
                      className={`secondary-button upload-button${busy ? " is-busy" : ""}`}
                    >
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={!!busy}
                        onChange={(e) => {
                          uploadScene(i + 1, e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                      내 이미지 올리기
                    </label>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => copyPrompt(i + 1, s)}
                    >
                      {copied === i + 1 ? "복사됨 ✓" : "그림 요청문 복사"}
                    </button>
                    {asset && fixing?.scene !== i + 1 && (
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={!!busy}
                        onClick={() => setFixing({ scene: i + 1, text: "" })}
                      >
                        수정 요청
                      </button>
                    )}
                  </div>
                  {fixing?.scene === i + 1 && (
                    <form
                      className="revise-box"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const ok = await run(
                          {
                            action: "image",
                            scene: i + 1,
                            instruction: fixing.text,
                          },
                          `image-${i + 1}`,
                        );
                        if (ok) setFixing(null);
                      }}
                    >
                      <textarea
                        rows={2}
                        maxLength={300}
                        value={fixing.text}
                        onChange={(e) =>
                          setFixing({ scene: i + 1, text: e.target.value })
                        }
                        placeholder="예: 머리를 포니테일로 묶어줘, 배경을 연습실로, 더 웃는 표정"
                      />
                      <div className="scene-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setFixing(null)}
                        >
                          취소
                        </button>
                        <button
                          type="submit"
                          disabled={!!busy || fixing.text.trim().length < 2}
                        >
                          {busy === `image-${i + 1}`
                            ? "고치는 중…"
                            : "반영해서 다시 그리기"}
                        </button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small">
          장면마다 고르세요: <strong>생성</strong>(AI가 그림, 무료 · 24시간에
          다해 약 85장 / 다른 브랜드 약 29장) 또는{" "}
          <strong>내 이미지 올리기</strong>(한도 없음). ChatGPT로 그릴 땐
          &ldquo;그림 요청문 복사&rdquo; → ChatGPT에 캐릭터 보드와 함께 붙여넣기
          → 사진 저장 → 올리기.
        </p>
      </section>

      {/* 3. Voice (narrated) / music (instatoon) */}
      {bubbles ? (
        <section className="panel step-panel">
          <h2>3. 배경음악</h2>
          <p className="muted">
            인스타툰 편은 내레이션 없이 말풍선과 배경음악으로 만듭니다.
            배경음악은 등록된 EP 음악 중에서 편마다 돌아가며 자동으로
            들어갑니다.
          </p>
        </section>
      ) : (
        <section className="panel step-panel">
          <div className="section-top">
            <h2>3. 한국어 내레이션</h2>
            {script && (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => run({ action: "voice" }, "voice")}
              >
                {busy === "voice"
                  ? "음성 생성 중… (최대 1분)"
                  : voice
                    ? "다시 생성"
                    : "음성 생성"}
              </button>
            )}
          </div>
          {voice ? (
            <>
              {/* biome-ignore lint/a11y/useMediaCaption: narration text is shown in the script step */}
              <audio
                controls
                preload="none"
                src={`/api/media/${voice.assetId}`}
              />
              <p className="muted small">
                {(voice.durationMs / 1000).toFixed(1)}초 · Gemini TTS · 목소리{" "}
                {voice.voice}
              </p>
            </>
          ) : (
            <p className="muted">
              {script ? "아직 음성이 없습니다." : "대본을 먼저 만들어 주세요."}
            </p>
          )}
        </section>
      )}

      {/* 4. Video */}
      <section className="panel step-panel">
        <div className="section-top">
          <h2>4. 영상 (1080×1920)</h2>
          <button
            type="button"
            disabled={!!busy || !imagesDone || !audioReady || !!pending}
            onClick={() => run({ action: "render" }, "render")}
          >
            {pending
              ? "합성 대기·진행 중"
              : render?.status === "succeeded"
                ? "다시 합성"
                : "영상 만들기"}
          </button>
        </div>
        {!imagesDone || !audioReady ? (
          <p className="muted">
            {bubbles
              ? "모든 장면 이미지가 있어야 영상을 만들 수 있습니다."
              : "모든 장면 이미지와 음성이 있어야 영상을 만들 수 있습니다."}
          </p>
        ) : null}
        {pending && (
          <p className="callout">
            GitHub Actions 렌더러가 순서대로 합성합니다. 보통 5~15분 걸리며, 이
            화면은 자동으로 갱신됩니다.
          </p>
        )}
        {render?.status === "failed" && (
          <p className="form-error">
            영상 합성에 실패했습니다 ({render.error}).
          </p>
        )}
        {(render?.status === "succeeded" ? render : lastGood) && (
          <VideoBlock
            render={(render?.status === "succeeded" ? render : lastGood)!}
            stale={render?.status !== "succeeded"}
          />
        )}
      </section>

      {/* 5. Approve */}
      <section className="panel step-panel">
        <div className="section-top">
          <h2>5. 검수·승인</h2>
          <button
            type="button"
            disabled={
              !!busy ||
              render?.status !== "succeeded" ||
              detail.content.state === "approved"
            }
            onClick={() => run({ action: "approve" }, "approve")}
          >
            {detail.content.state === "approved" ? "승인됨" : "이 영상 승인"}
          </button>
        </div>
        <p className="muted">
          승인해도 자동 게시는 되지 않습니다. 게시 연동은 별도 단계에서 사용자
          확인 후 켭니다.
        </p>
      </section>

      <details className="panel versions">
        <summary>버전 기록 ({detail.versions.length})</summary>
        <ul>
          {detail.versions.map((v) => (
            <li key={v.id}>
              버전 {v.version} · {new Date(v.createdAt).toLocaleString("ko-KR")}
              <code className="break">{JSON.stringify(v.models)}</code>
            </li>
          ))}
        </ul>
      </details>
    </main>
  );
}

function VideoBlock({
  render,
  stale,
}: {
  render: { id: string; durationMs: number | null };
  stale: boolean;
}) {
  return (
    <div className="video-block">
      {stale && <p className="muted">이전 버전으로 만든 영상입니다.</p>}
      {/* biome-ignore lint/a11y/useMediaCaption: captions are burned into the video */}
      <video
        controls
        playsInline
        preload="metadata"
        poster={`/api/renders/${render.id}/file?cover=1`}
        src={`/api/renders/${render.id}/file`}
      />
      <p>
        <a
          className="action-link"
          href={`/api/renders/${render.id}/file?download=1`}
        >
          MP4 다운로드
        </a>{" "}
        {render.durationMs && (
          <span className="muted">
            {(render.durationMs / 1000).toFixed(1)}초
          </span>
        )}
      </p>
    </div>
  );
}
