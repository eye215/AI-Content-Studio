"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Receipt } from "../../../server/reels/library";
import type { Review } from "../../../server/reels/reviews";

const labels = {
  approved: "승인 완료 · 아직 게시되지 않았어요",
  changes_requested: "수정 요청됨 · 새 수정본을 기다리고 있어요",
  superseded: "이전 버전 · 새 수정본을 확인해 주세요",
};
const errors: Record<string, string> = {
  CONFLICT: "화면이 변경됐어요. 새로고침한 뒤 다시 확인해 주세요.",
  NEW_REVISION_REQUIRED:
    "수정 요청한 원본은 승인할 수 없어요. 새 수정본을 확인해 주세요.",
  REVIEW_SUPERSEDED: "새 수정본이 있어요. 최신 영상을 확인해 주세요.",
  REVIEW_ARTIFACT_CHANGED:
    "영상이나 증빙이 바뀌었어요. 다시 제작·확인해야 해요.",
  REVIEW_ARTIFACT_UNAVAILABLE:
    "영상 또는 권리 증빙을 확인할 수 없어 승인을 멈췄어요.",
  REVISION_PARENT_INVALID: "이전 수정 요청과 연결을 확인할 수 없어요.",
  UNAUTHENTICATED: "다시 로그인해 주세요.",
  FORBIDDEN: "운영자만 영상을 승인할 수 있어요.",
};
export default function ReviewCard({
  reel,
  review,
  history,
  canWrite,
  canApprove,
}: {
  reel: Receipt;
  review?: Review;
  history: {
    id: string;
    action: string;
    feedback: string;
    createdAt: string;
    renderKey: string;
  }[];
  canWrite: boolean;
  canApprove: boolean;
}) {
  const router = useRouter();
  const [feedback, setFeedback] = useState("");
  const [watched, setWatched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const superseded = review?.state === "superseded";
  const approved = review?.state === "approved" && review.current;
  async function submit(action: "approve" | "request_changes") {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/reels/${reel.channelId}/${reel.id}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            expectedRevision: review?.revision ?? 0,
            ...(action === "approve" ? { watched } : { feedback }),
          }),
        },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          errors[body.error?.code] ?? "저장하지 못했어요. 다시 시도해 주세요.",
        );
      setMessage(
        action === "approve"
          ? "승인을 저장했어요. 게시 기능이 연결되기 전까지 외부에 나가지 않아요."
          : "수정 요청을 저장했어요. 수정본이 완성되면 다시 확인해 주세요. 현재 자동 수정 엔진은 준비 중이에요.",
      );
      setFeedback("");
      setWatched(false);
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "연결을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="review-card">
      <h2>{reel.title}</h2>
      <video
        controls
        preload="metadata"
        playsInline
        style={{ width: "100%", maxWidth: 360 }}
        src={`/api/reels/${reel.channelId}/${reel.id}`}
      >
        <track kind="captions" />
      </video>
      {reel.artwork === "built-in-vector" && (
        <p>
          기본 벡터 작화 · 무음 · NVIDIA 생성 이미지 아님 ·{" "}
          <a
            href={`/api/reels/${reel.channelId}/${reel.id}?file=post&download=1`}
          >
            게시글 TXT 다운로드
          </a>
        </p>
      )}
      <p>
        <a href={`/api/reels/${reel.channelId}/${reel.id}?download=1`}>
          MP4 다운로드
        </a>{" "}
        ·{" "}
        <a
          href={`/api/reels/${reel.channelId}/${reel.id}?file=storyboard&download=1`}
        >
          제작 정보 다운로드
        </a>
      </p>
      <p>
        {reel.durationMs / 1000}초 ·{" "}
        {review
          ? review.state === "approved" && !review.current
            ? "설정이 바뀌었어요 · 다시 확인해 주세요"
            : labels[review.state]
          : "확인 대기"}
      </p>
      {history.filter((e) => e.feedback).length > 0 && (
        <details>
          <summary>내가 요청한 수정 내용</summary>
          <ul>
            {history
              .filter((e) => e.feedback)
              .map((e) => (
                <li key={e.id} style={{ whiteSpace: "pre-wrap" }}>
                  {e.feedback}
                </li>
              ))}
          </ul>
        </details>
      )}
      {!superseded && (
        <>
          <label htmlFor={`feedback-${reel.id}`}>어떻게 바꿀까요?</label>
          <textarea
            id={`feedback-${reel.id}`}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="예: 목소리를 밝게 바꾸고, 첫 3초를 더 짧게 해줘"
            maxLength={2000}
            rows={3}
            disabled={!canWrite || busy}
          />
          <div className="review-actions">
            <button
              type="button"
              disabled={!canWrite || busy || !feedback.trim()}
              onClick={() => submit("request_changes")}
            >
              수정 요청
            </button>
            {!approved && review?.state !== "changes_requested" && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={watched}
                    onChange={(e) => setWatched(e.target.checked)}
                    disabled={!canApprove || busy}
                  />{" "}
                  영상을 보고 내용·음성·자막을 확인했어요
                </label>
                <button
                  type="button"
                  disabled={!canApprove || busy || !watched}
                  onClick={() => submit("approve")}
                >
                  이 영상 승인
                </button>
              </>
            )}
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </article>
  );
}
