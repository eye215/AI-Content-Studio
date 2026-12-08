"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  type ModelTask,
  modelRoles,
  taskLabels,
} from "../../../../supabase/functions/instatoon-phase1/model-roles";
import type { ToonPlan } from "../../../server/instatoon/production";

type Episode = { id: string; title: string; fields: { episode_no?: number } };
type Receipt = {
  id: string;
  channelId: string;
  title: string;
  durationMs: number;
};
const directions = [
  "rest",
  "desk",
  "ideas",
  "overload",
  "work",
  "tired",
  "pause",
  "resolve",
] as const;
const directionNames = [
  "쉬는 모습",
  "책상 앞",
  "아이디어",
  "늘어난 할 일",
  "작업 중",
  "지친 모습",
  "잠시 멈춤",
  "다시 다짐",
];
export default function Producer({
  enabled,
  canWrite,
  renderEnabled = true,
}: {
  enabled: boolean;
  canWrite: boolean;
  renderEnabled?: boolean;
}) {
  const [episodes, setEpisodes] = useState<Episode[]>([]),
    [episode, setEpisode] = useState(""),
    [channels, setChannels] = useState<{ id: string; name: string }[]>([]),
    [channel, setChannel] = useState(""),
    [plan, setPlan] = useState<ToonPlan | null>(null),
    [receipt, setReceipt] = useState<Receipt | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [diagnostic, setDiagnostic] = useState<unknown>(null),
    [accept, setAccept] = useState(false),
    [testTask, setTestTask] = useState<ModelTask>("script");
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    Promise.all([
      fetch("/api/instatoon?view=episodes", {
        signal: abort.signal,
        cache: "no-store",
      }),
      fetch("/api/channels", { signal: abort.signal, cache: "no-store" }),
    ])
      .then(async ([a, b]) => {
        if (!a.ok || !b.ok) throw Error("목록을 불러오지 못했어요.");
        const e = await a.json(),
          c = await b.json();
        setEpisodes(e.rows);
        setEpisode(
          e.rows.find((x: Episode) => x.fields.episode_no === 2)?.id ||
            e.rows[0]?.id ||
            "",
        );
        const available = c.channels.filter(
          (x: { status: string }) => x.status !== "archived",
        );
        setChannels(available);
        setChannel(
          available.find(
            (x: { name: string }) => x.name === "다 잘하고 싶은데요",
          )?.id || "",
        );
      })
      .catch((e) => {
        if (!abort.signal.aborted) setMessage(e.message);
      });
    return () => abort.abort();
  }, [enabled]);
  async function call(input: unknown) {
    const r = await fetch("/api/instatoon/production", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
      body = await r.json();
    if (!r.ok)
      throw Error(
        (
          {
            INSTATOON_STORYBOARD_REQUIRED:
              "등록된 콘티가 없는 회차예요. 원본 콘티를 먼저 등록해 주세요.",
            RENDER_EXISTS_OR_IN_PROGRESS:
              "같은 영상이 이미 제작됐어요. 영상 검수 화면에서 확인해 주세요.",
            INSTATOON_SOURCE_CHANGED:
              "원본 내용이 변경됐어요. 콘티를 다시 불러와 주세요.",
            INSTATOON_RENDER_BUSY: "현재 제작 중인 영상이 있어요.",
            FORBIDDEN: "관리자 권한이 필요해요.",
          } as Record<string, string>
        )[body.error?.code] ||
          `진행하지 못했어요 (${body.error?.code || r.status}).`,
      );
    return body;
  }
  async function run(action: "plan" | "test" | "render") {
    setBusy(true);
    setMessage("");
    try {
      if (action === "plan") {
        setPlan(await call({ action, episodeId: episode }));
        setReceipt(null);
        setAccept(false);
      } else if (action === "test") {
        setDiagnostic(await call({ action, task: testTask }));
        setMessage(
          "실제 API 점검 결과예요. 성공하지 않은 모델은 생성 완료로 처리하지 않습니다.",
        );
      } else if (plan) {
        setReceipt(
          await call({
            action,
            plan,
            channelId: channel,
            artwork: "built-in-vector",
          }),
        );
        setMessage(
          "MP4를 만들고 전체 디코딩 검사를 통과했어요. 다운로드 전 영상을 확인해 주세요.",
        );
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "연결을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="instatoon-producer">
      <h2>인스타툰 한 편 만들기</h2>
      <p>
        등록된 콘티 → 기본 캐릭터 작화 → 자막 합성 → 9:16 MP4 → 검수·다운로드
      </p>
      {!renderEnabled && (
        <p role="status" className="policy-note">
          이 운영 환경의 영상 합성 연결은 아직 준비되지 않았습니다. 기존 콘티
          조회는 가능하며, 현재 기본 벡터 초안은 게시용 완성 콘텐츠에 포함하지
          않습니다.
        </p>
      )}
      <p className="muted">
        EP.20까지 직접 게시합니다. 자동 게시·예약은 실행하지 않습니다.
      </p>
      <label htmlFor="toon-episode">확정 에피소드</label>
      <select
        id="toon-episode"
        disabled={!enabled || busy}
        value={episode}
        onChange={(e) => {
          setEpisode(e.target.value);
          setPlan(null);
          setReceipt(null);
        }}
      >
        {episodes.map((e) => (
          <option key={e.id} value={e.id}>
            EP.{String(e.fields.episode_no).padStart(2, "0")} · {e.title}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={!enabled || !episode || busy}
        onClick={() => run("plan")}
      >
        기존 대본·콘티 불러오기
      </button>
      <details>
        <summary>AI 모델별 담당 역할</summary>
        <p>
          작업에 필요한 모델만 호출합니다. 무료 확인이 없는 모델과 유료 대체
          경로는 실행하지 않습니다.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>모델</th>
                <th>담당 역할</th>
                <th>우선순위</th>
              </tr>
            </thead>
            <tbody>
              {modelRoles.map((m) => (
                <tr key={m.key}>
                  <td>{m.label}</td>
                  <td>{m.tasks.map((t) => taskLabels[t]).join(" · ")}</td>
                  <td>{m.priority}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <details>
        <summary>NVIDIA 실제 호출 점검</summary>
        <p>
          서버 Secrets만 사용합니다. 합성 문장으로 추론을 점검하며 경험담을
          전송하지 않습니다. 실패 시 유료 모델로 바꾸지 않습니다.
        </p>
        <label htmlFor="test-model-task">점검할 작업</label>
        <select
          id="test-model-task"
          value={testTask}
          disabled={!enabled || busy}
          onChange={(e) => setTestTask(e.target.value as ModelTask)}
        >
          {(
            [
              "script",
              "character_image",
              "character_qc",
              "script_backup",
              "video_qc",
              "post",
              "ocr",
              "safety",
            ] as const
          ).map((t) => (
            <option key={t} value={t}>
              {taskLabels[t]}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!enabled || !canWrite || busy}
          onClick={() => run("test")}
        >
          선택 작업 모델 점검
        </button>
        {diagnostic !== null && (
          <pre className="instatoon-detail">
            {JSON.stringify(diagnostic, null, 2)}
          </pre>
        )}
      </details>
      {plan && (
        <>
          <h3>{plan.title}</h3>
          <p>{plan.synopsis}</p>
          <details>
            <summary>다해 캐릭터 설정</summary>
            <pre className="instatoon-detail">
              {JSON.stringify(plan.character.style, null, 2)}
            </pre>
          </details>
          <div className="toon-scenes">
            {plan.scenes.map((s, i) => (
              <article key={s.sceneNo} className="review-card">
                <h4>컷 {s.sceneNo}</h4>
                <p>{s.caption}</p>
                <label htmlFor={`direction-${i}`}>작화 장면</label>
                <select
                  id={`direction-${i}`}
                  value={s.direction}
                  disabled={busy || !canWrite}
                  onChange={(e) => {
                    setPlan({
                      ...plan,
                      scenes: plan.scenes.map((x, j) =>
                        j === i
                          ? {
                              ...x,
                              direction: e.target.value as typeof x.direction,
                            }
                          : x,
                      ),
                    });
                    setReceipt(null);
                  }}
                >
                  {directions.map((d, j) => (
                    <option key={d} value={d}>
                      {directionNames[j]}
                    </option>
                  ))}
                </select>
                <details>
                  <summary>컷별 작화 프롬프트</summary>
                  <p>{s.imagePrompt}</p>
                </details>
              </article>
            ))}
          </div>
          <label htmlFor="toon-post">게시글 · 직접 수정 가능</label>
          <textarea
            id="toon-post"
            value={plan.post}
            maxLength={2200}
            rows={7}
            disabled={busy || !canWrite}
            onChange={(e) => {
              setPlan({ ...plan, post: e.target.value });
              setReceipt(null);
            }}
          />
          <label htmlFor="toon-channel">기존 관리자 채널</label>
          <select
            id="toon-channel"
            value={channel}
            disabled={busy || !canWrite}
            onChange={(e) => {
              setChannel(e.target.value);
              setReceipt(null);
            }}
          >
            <option value="">채널 선택</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {!channels.length && (
            <p>
              <Link href="/studio/brands">
                브랜드 관리에서 채널을 먼저 만들어 주세요.
              </Link>
            </p>
          )}
          <p>
            기본 작화는 DB에 저장된 긴 갈색 웨이브·점눈·아이보리 니트 설정을
            참고한 벡터 그림입니다. NVIDIA 이미지가 아닙니다. 한국어 자막은
            FFmpeg에서 별도로 합성하며 영상에는 무음 트랙이 들어갑니다.
          </p>
          <p className="muted">
            NVIDIA 이미지 생성은 현재 엔드포인트 오류로 사용할 수 없습니다. 기본
            작화 결과와 AI 생성 이미지는 구분합니다.
          </p>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={accept}
              disabled={busy || !canWrite}
              onChange={(e) => setAccept(e.target.checked)}
            />{" "}
            기존 콘티와 기본 벡터 작화로 검수용 영상을 만들어요.
          </label>
          <button
            type="button"
            disabled={
              !renderEnabled ||
              !canWrite ||
              busy ||
              !accept ||
              !channel ||
              !plan.post.trim()
            }
            onClick={() => run("render")}
          >
            {busy ? "작업 중…" : "MP4 만들기"}
          </button>
        </>
      )}
      {receipt && (
        <article className="review-card">
          <h3>{receipt.title}</h3>
          <video
            controls
            playsInline
            preload="metadata"
            style={{ width: "100%", maxWidth: 360 }}
            src={`/api/reels/${receipt.channelId}/${receipt.id}`}
          >
            <track kind="captions" />
          </video>
          <p>{receipt.durationMs / 1000}초 · 기본 벡터 작화 · 최종 검수 대기</p>
          <div className="review-actions">
            <a
              href={`/api/reels/${receipt.channelId}/${receipt.id}?download=1`}
            >
              MP4 다운로드
            </a>
            <a
              href={`/api/reels/${receipt.channelId}/${receipt.id}?file=post&download=1`}
            >
              게시글 TXT 다운로드
            </a>
            <a
              href={`/api/reels/${receipt.channelId}/${receipt.id}?file=storyboard&download=1`}
            >
              대본·콘티 다운로드
            </a>
            <Link href="/studio/reels">영상 검수·수정 요청</Link>
          </div>
        </article>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
