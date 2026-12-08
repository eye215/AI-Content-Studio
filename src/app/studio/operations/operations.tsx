"use client";
import { useState } from "react";
import type { Channel } from "../../../server/channels";
import type { destinations } from "../../../server/providers/upload-post";
import type { recommend } from "../../../server/recommendations";

type Destination = ReturnType<typeof destinations>[number];
const errors: Record<string, string> = {
  UPLOAD_POST_CREDENTIALS_MISSING:
    "사이트 서버의 Upload-Post 연동 설정이 필요합니다. 기존 Instagram 계정을 다시 연결할 필요는 없습니다.",
  YOUTUBE_API_KEY_MISSING:
    "사이트 서버의 YouTube 검색 API 설정이 필요합니다. 계정 게시 연결과 별개의 읽기 전용 기능입니다.",
  ACCOUNT_IDENTITY_UNVERIFIED:
    "계정의 고정 ID를 확인하지 못해 매핑을 보류했습니다.",
  ACCOUNT_ALREADY_MAPPED:
    "이 계정은 다른 콘셉트에 연결돼 있습니다. 별도 계정을 선택하세요.",
  RESEARCH_DAILY_LIMIT: "무료 한도 보호를 위해 24시간당 분석 5회로 제한합니다.",
  RESEARCH_COOLDOWN: "분석 요청 후 1분 뒤 다시 시도하세요.",
  CONFLICT: "채널 설정이 변경됐습니다. 페이지를 새로고침하세요.",
  FORBIDDEN: "이 작업은 운영자만 실행할 수 있습니다.",
  YOUTUBE_ACCESS_OR_QUOTA_BLOCKED:
    "YouTube API 권한 또는 무료 한도를 확인하세요.",
};
async function api(path: string, body?: unknown) {
  const r = await fetch(
    path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const result = await r.json();
  if (!r.ok)
    throw new Error(
      errors[result.error?.code] ??
        `요청을 완료하지 못했습니다 (${result.error?.code ?? r.status}).`,
    );
  return result;
}
export default function Operations({
  initialChannels,
  canWrite,
}: {
  initialChannels: Channel[];
  canWrite: boolean;
}) {
  const [channels, setChannels] = useState(
    initialChannels.filter((c) => c.status !== "archived"),
  );
  const [selected, setSelected] = useState(channels[0]?.id ?? "");
  const [profiles, setProfiles] = useState<Destination[]>([]);
  const [items, setItems] = useState<ReturnType<typeof recommend>[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [ccOnly, setCcOnly] = useState(false);
  const [mapping, setMapping] = useState<
    {
      channelId: string;
      handle: string;
      profile: string;
      verifiedAt?: string;
    }[]
  >([]);
  const active = channels.find((c) => c.id === selected);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "실패했습니다.");
    } finally {
      setBusy(false);
    }
  }
  const recommendations = `/api/channels/${selected}/recommendations`;
  return (
    <>
      <label>
        콘셉트{" "}
        <select
          value={selected}
          disabled={busy}
          onChange={(e) => {
            setSelected(e.target.value);
            setItems([]);
            setNotice("");
          }}
        >
          {channels.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {!active ? (
        <p>먼저 관리자에서 채널 콘셉트를 만들어 주세요.</p>
      ) : (
        <>
          <section>
            <h2>인기 영상 분석·소재 추천</h2>
            <p>
              최근 30일 중 콘셉트 키워드로 찾은 인기 후보입니다. 전체 YouTube
              순위나 수익 예측이 아닙니다.
            </p>
            <label>
              <input
                type="checkbox"
                checked={ccOnly}
                onChange={(e) => setCcOnly(e.target.checked)}
                disabled={busy}
              />{" "}
              CC 라이선스 표시 영상만 검색
            </label>
            <button
              type="button"
              disabled={busy || !canWrite}
              onClick={() =>
                run(async () => {
                  const r = await api(recommendations, { ccOnly });
                  setItems(r.items);
                  setNotice(`${r.items.length}개 분석 결과를 저장했습니다.`);
                })
              }
            >
              분석·추천 갱신
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const r = await api(recommendations);
                  setItems(r.items);
                  setNotice(`${r.items.length}개 저장 결과를 불러왔습니다.`);
                })
              }
            >
              저장 결과 보기
            </button>
            {items.map((v) => (
              <article key={v.videoId}>
                <h3>
                  <a href={v.url} target="_blank" rel="noreferrer">
                    {v.title}
                  </a>
                </h3>
                <p>
                  {v.author} · 추천 점수 {v.score}/100
                </p>
                <p>
                  조회 {v.views?.toLocaleString() ?? "미공개"} · 좋아요{" "}
                  {v.likes?.toLocaleString() ?? "미공개"} · 댓글{" "}
                  {v.comments?.toLocaleString() ?? "미공개"}
                </p>
                <p>
                  게시 이후 일평균 조회:{" "}
                  {v.averageDailyViews?.toLocaleString() ?? "미확인"} · 관측 간
                  시간당 증가:{" "}
                  {v.recentViewsPerHour?.toLocaleString() ?? "후속 관측 필요"}
                </p>
                <p>{v.reasons.join(" · ")}</p>
                <p>{v.approach}</p>
                <p>
                  라이선스 표시: {v.license} · 재사용 권리 검토 필요 · 예상
                  수익/제작 비용 미확인
                </p>
                <small>관측: {v.observedAt}</small>
              </article>
            ))}
          </section>
          <section>
            <h2>Instagram 계정 연결</h2>
            <p>
              계정 매핑은 게시 승인이 아닙니다. 이 화면에서는 게시하지 않습니다.
            </p>
            <button
              type="button"
              disabled={busy || !canWrite}
              onClick={() =>
                run(async () => {
                  const r = await api("/api/connections");
                  setProfiles(r.destinations);
                  setMapping(r.mappings);
                  setNotice("현재 연결 상태를 조회했습니다.");
                })
              }
            >
              연결 계정 확인
            </button>
            {mapping
              .filter((m) => m.channelId === selected)
              .map((m) => (
                <p key={m.profile}>
                  저장된 대상: @{m.handle.replace(/^@/, "")} · {m.profile} ·
                  자동 게시 꺼짐
                  {m.verifiedAt ? ` · 마지막 확인 ${m.verifiedAt}` : ""}
                </p>
              ))}
            {profiles.map((p) => (
              <article key={p.profile}>
                <h3>
                  {p.profile} · {p.handle ?? "Instagram 미연결"}
                </h3>
                <p>
                  {p.connected ? "연결 확인" : "연결 확인 필요"}
                  {p.connected && !p.externalId ? " · 고정 계정 ID 미확인" : ""}
                </p>
                <button
                  type="button"
                  disabled={busy || !canWrite || !p.connected || !p.externalId}
                  onClick={() =>
                    run(async () => {
                      const r = await api("/api/connections", {
                        channelId: selected,
                        profile: p.profile,
                        expectedRevision: active.revision,
                        action: "map",
                      });
                      setChannels((cs) =>
                        cs.map((c) =>
                          c.id === selected
                            ? { ...c, revision: r.revision }
                            : c,
                        ),
                      );
                      setMapping((ms) => [
                        ...ms.filter((m) => m.channelId !== selected),
                        r,
                      ]);
                      setNotice(
                        "콘셉트에 계정을 저장했습니다. 게시에는 영상별 승인이 필요합니다.",
                      );
                    })
                  }
                >
                  이 콘셉트에 매핑
                </button>
                {!p.connected && (
                  <button
                    type="button"
                    disabled={busy || !canWrite || p.blocked}
                    onClick={() =>
                      run(async () => {
                        const r = await api("/api/connections", {
                          channelId: selected,
                          profile: p.profile,
                          expectedRevision: active.revision,
                          action: "connect",
                        });
                        window.location.assign(r.url);
                      })
                    }
                  >
                    Instagram 연결 화면으로
                  </button>
                )}
              </article>
            ))}
          </section>
        </>
      )}
      <p role="status" aria-live="polite">
        {busy ? "처리 중…" : notice}
      </p>
    </>
  );
}
