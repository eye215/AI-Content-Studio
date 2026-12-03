"use client";
import { type FormEvent, useEffect, useState } from "react";
import { type ChannelPolicy, channelPresets } from "../../domain/channel";
import type { Channel } from "../../server/channels";

const statusLabel = { draft: "준비 중", active: "운영 중", archived: "보관됨" };
const templateLabel = {
  product_discovery: "제품 발견형",
  before_after: "실제 전후 비교형",
  explainer: "정보 해설형",
  top_n: "TOP N형",
};
const days = ["일", "월", "화", "수", "목", "금", "토"];
async function change(url: string, method: string, input: unknown) {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      window.location.assign("/login");
      throw new Error("로그인이 만료되었습니다.");
    }
    throw new Error(
      response.status === 409
        ? "다른 변경이 먼저 저장되었습니다. ‘최신 상태 불러오기’로 확인하세요."
        : response.status === 400
          ? "입력값을 확인하세요. 시간대·시간·필수 항목이 올바른지 확인해 주세요."
          : "저장하지 못했습니다. 서버 상태를 확인한 후 다시 시도하세요.",
    );
  }
  return data.channel as Channel;
}
type Saved = (channel: Channel) => void;
export default function ChannelManager({
  initialChannels,
  canWrite,
}: {
  initialChannels: Channel[];
  canWrite: boolean;
}) {
  const [channels, setChannels] = useState(initialChannels);
  const [selected, setSelected] = useState<string | null>(
    initialChannels[0]?.id ?? null,
  );
  const [creating, setCreating] = useState(initialChannels.length === 0);
  const [notice, setNotice] = useState("");
  const active = channels.find((c) => c.id === selected);
  function saved(channel: Channel) {
    setChannels((current) => [
      channel,
      ...current.filter((item) => item.id !== channel.id),
    ]);
    setSelected(channel.id);
    setCreating(false);
    setNotice("DB에 저장했습니다. 자동 게시 설정은 꺼져 있습니다.");
  }
  return (
    <>
      <section className="workspace-summary" aria-label="실제 작업 공간 상태">
        <div>
          <strong>{channels.length}</strong>
          <span>저장한 채널</span>
        </div>
        <div>
          <strong>
            {channels.filter((c) => c.status !== "archived").length}
          </strong>
          <span>관리 중인 콘셉트</span>
        </div>
        <div>
          <strong>미연결</strong>
          <span>SNS OAuth · Phase 5 대기</span>
        </div>
        <div>
          <strong>게시 OFF</strong>
          <span>개별 영상 승인 필요</span>
        </div>
      </section>
      <p role="status" className="save-notice">
        {notice}
      </p>
      <div className="channels-layout">
        <aside className="channel-list" aria-label="채널 목록">
          <div className="section-top">
            <h2>나의 채널</h2>
            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setCreating(true);
                  setNotice("");
                }}
              >
                + 새 채널
              </button>
            )}
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={() => window.location.reload()}
          >
            최신 상태 불러오기
          </button>
          {channels.length === 0 && (
            <p className="empty-copy">
              첫 채널의 콘셉트와 운영 정책을 설정하세요.
            </p>
          )}
          {channels.map((channel) => (
            <button
              type="button"
              key={channel.id}
              aria-pressed={!creating && channel.id === selected}
              className="channel-select"
              onClick={() => {
                setSelected(channel.id);
                setCreating(false);
                setNotice("");
              }}
            >
              <span
                className="channel-marker"
                style={{
                  background:
                    channel.activePolicy?.policy.brand.color ?? "#14766c",
                }}
              />
              <span>
                <strong>{channel.name}</strong>
                <small>
                  {statusLabel[channel.status]} · 정책 v
                  {channel.activePolicy?.version ?? "없음"}
                </small>
                <span className="channel-concept">
                  {channel.activePolicy?.policy.concept ?? "정책 미설정"}
                </span>
              </span>
            </button>
          ))}
        </aside>
        <section
          className="channel-detail"
          aria-label={creating ? "새 채널 설정" : "선택한 채널 설정"}
        >
          {creating && canWrite ? (
            <CreateChannel
              onSaved={saved}
              onCancel={() => setCreating(false)}
            />
          ) : active ? (
            <ExistingChannel
              key={`${active.id}:${active.revision}`}
              channel={active}
              onSaved={saved}
              canWrite={canWrite}
            />
          ) : (
            <p>목록에서 채널을 선택하세요.</p>
          )}
        </section>
      </div>
    </>
  );
}
function CreateChannel({
  onSaved,
  onCancel,
}: {
  onSaved: Saved;
  onCancel: () => void;
}) {
  const [preset, setPreset] = useState(channelPresets[0].id);
  const selected =
    channelPresets.find((item) => item.id === preset) ?? channelPresets[0];
  return (
    <>
      <p className="eyebrow">NEW CHANNEL</p>
      <h2>콘셉트를 작업 공간으로</h2>
      <p className="muted">
        프리셋을 출발점으로 사용하고 채널에 맞게 수정하세요.
      </p>
      <fieldset className="preset-options">
        <legend>콘셉트 프리셋</legend>
        {channelPresets.map((item) => (
          <button
            type="button"
            className="preset-choice"
            key={item.id}
            aria-pressed={preset === item.id}
            onClick={() => setPreset(item.id)}
          >
            <strong>{item.label}</strong>
            <span>{item.name}</span>
          </button>
        ))}
      </fieldset>
      <PolicyForm
        key={preset}
        initial={selected.policy}
        initialName={selected.name}
        onSaved={onSaved}
      />
      <button className="secondary-button" type="button" onClick={onCancel}>
        닫기
      </button>
    </>
  );
}
function ExistingChannel({
  channel,
  onSaved,
  canWrite,
}: {
  channel: Channel;
  onSaved: Saved;
  canWrite: boolean;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function metadata(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = new FormData(event.currentTarget);
    try {
      onSaved(
        await change(`/api/channels/${channel.id}`, "PATCH", {
          expectedRevision: channel.revision,
          name: values.get("name"),
          status: values.get("status"),
        }),
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-top">
        <div>
          <p className="eyebrow">CHANNEL SETTINGS</p>
          <h2>{channel.name}</h2>
        </div>
        <span className="soft-badge">게시 OFF</span>
      </div>
      <form className="studio-form channel-metadata" onSubmit={metadata}>
        <fieldset disabled={!canWrite || busy}>
          <legend>채널 기본 정보</legend>
          <div className="form-columns">
            <label>
              채널 이름
              <input
                name="name"
                defaultValue={channel.name}
                required
                maxLength={120}
              />
            </label>
            <label>
              관리 상태
              <select name="status" defaultValue={channel.status}>
                {Object.entries(statusLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="field-hint">
            보관은 기록을 유지합니다. ‘운영 중’도 자동 게시를 활성화하지
            않습니다.
          </p>
          <button type="submit">기본 정보 저장</button>
        </fieldset>
        <p role="alert" className="form-error">
          {error}
        </p>
      </form>
      {channel.activePolicy ? (
        <PolicyForm
          initial={channel.activePolicy.policy}
          channel={channel}
          onSaved={onSaved}
          disabled={!canWrite || channel.status === "archived"}
        />
      ) : (
        <p>정책이 아직 없습니다.</p>
      )}
      <ChannelHistory id={channel.id} />
    </>
  );
}
function PolicyForm({
  initial,
  initialName,
  channel,
  onSaved,
  disabled = false,
}: {
  initial: ChannelPolicy;
  initialName?: string;
  channel?: Channel;
  onSaved: Saved;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [color, setColor] = useState(initial.brand.color);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = new FormData(event.currentTarget);
    const value = (key: string) => String(values.get(key) ?? "");
    const lines = (key: string) =>
      value(key)
        .split(/[,\n]/)
        .map((v) => v.trim())
        .filter(Boolean);
    const policy = {
      concept: value("concept"),
      audience: value("audience"),
      language: value("language"),
      tone: value("tone"),
      topics: lines("topics"),
      prohibitedTopics: lines("prohibitedTopics"),
      brand: {
        color: value("color"),
        font: value("font"),
        template: value("template"),
      },
      cadence: {
        timezone: value("timezone"),
        weekdays: values.getAll("weekdays").map(Number),
        times: lines("times"),
      },
      monetization: {
        mode: value("monetization"),
        disclosure: value("disclosure"),
      },
      reviewMode: "manual",
    };
    try {
      onSaved(
        await change(
          channel ? `/api/channels/${channel.id}/policies` : "/api/channels",
          "POST",
          channel
            ? { expectedRevision: channel.revision, policy }
            : { name: value("name"), policy },
        ),
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="studio-form policy-form">
      <fieldset disabled={disabled || busy}>
        <legend>
          {channel
            ? `운영 정책 · 현재 v${channel.activePolicy?.version}`
            : "채널과 운영 정책"}
        </legend>
        {initialName !== undefined && (
          <label>
            채널 이름
            <input
              name="name"
              defaultValue={initialName}
              required
              maxLength={120}
            />
          </label>
        )}
        <label>
          콘셉트
          <textarea
            name="concept"
            defaultValue={initial.concept}
            required
            maxLength={2000}
          />
        </label>
        <div className="form-columns">
          <label>
            타깃 시청자
            <input
              name="audience"
              defaultValue={initial.audience}
              required
              maxLength={500}
            />
          </label>
          <label>
            영상 언어
            <select name="language" defaultValue={initial.language}>
              <option value="ko">한국어</option>
              <option value="en">영어</option>
              <option value="ja">일본어</option>
            </select>
          </label>
        </div>
        <label>
          말투와 표현 원칙
          <textarea
            name="tone"
            defaultValue={initial.tone}
            required
            maxLength={300}
          />
        </label>
        <div className="form-columns">
          <label>
            소재 키워드
            <textarea
              name="topics"
              defaultValue={initial.topics.join("\n")}
              maxLength={2400}
            />
          </label>
          <label>
            금지 주제
            <textarea
              name="prohibitedTopics"
              defaultValue={initial.prohibitedTopics.join("\n")}
              maxLength={2400}
            />
          </label>
        </div>
        <p className="field-hint">
          한 줄에 하나씩, 최대 30개. 각 항목 80자 이내.
        </p>
        <div className="form-columns">
          <label>
            브랜드 색상
            <input
              name="color"
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
          <label>
            폰트 설정
            <select name="font" defaultValue={initial.brand.font}>
              <option value="system">시스템 폰트</option>
              <option value="Noto Sans KR">
                Noto Sans KR · 실제 파일 검증 필요
              </option>
            </select>
          </label>
        </div>
        <div className="brand-preview" style={{ borderLeftColor: color }}>
          <span style={{ color }}>●</span>
          <strong>콘셉트에 맞는 일관된 브랜드</strong>
          <small>설정 미리보기 · 로고/폰트 파일 업로드는 후속 단계</small>
        </div>
        <label>
          영상 템플릿
          <select name="template" defaultValue={initial.brand.template}>
            {Object.entries(templateLabel).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <p className="field-hint">
          제작 엔진은 Phase 3에서 연결합니다. 이 설정만으로 영상이 생성되지는
          않습니다.
        </p>
        <div className="form-columns">
          <label>
            게시 기준 시간대
            <input
              name="timezone"
              defaultValue={initial.cadence.timezone}
              required
              maxLength={80}
              list="timezones"
            />
            <datalist id="timezones">
              <option value="Asia/Seoul" />
              <option value="America/New_York" />
              <option value="Europe/London" />
              <option value="UTC" />
            </datalist>
          </label>
          <label>
            희망 게시 시각
            <input
              name="times"
              defaultValue={initial.cadence.times.join(", ")}
              required
              placeholder="19:00, 21:00"
            />
          </label>
        </div>
        <fieldset className="weekday-field">
          <legend>희망 게시 요일</legend>
          {days.map((day, index) => (
            <label key={day}>
              <input
                type="checkbox"
                name="weekdays"
                value={index}
                defaultChecked={initial.cadence.weekdays.includes(index)}
              />
              {day}
            </label>
          ))}
        </fieldset>
        <p className="field-hint">
          시간대와 주기만 저장합니다. 미승인 예약·작업 생성은 하지 않습니다.
        </p>
        <label>
          수익화 방향
          <select name="monetization" defaultValue={initial.monetization.mode}>
            <option value="none">미설정</option>
            <option value="affiliate">제휴</option>
            <option value="sponsorship">협찬</option>
            <option value="platform_ads">플랫폼 광고 수익</option>
          </select>
        </label>
        <label>
          광고·제휴 표시 원칙
          <textarea
            name="disclosure"
            defaultValue={initial.monetization.disclosure}
            maxLength={500}
          />
        </label>
        <div className="policy-note">
          <strong>수동 승인 필수 · 자동 게시 OFF</strong>
          <p>
            변경은 새 정책 버전으로 저장합니다. 기존 정책·승인 영상·게시 기록은
            보존합니다.
          </p>
        </div>
        {disabled ? (
          <p className="muted">
            읽기 전용입니다. 보관된 채널은 기본 정보에서 상태를 변경한 후 정책을
            수정하세요.
          </p>
        ) : (
          <button type="submit">
            {busy ? "저장 중…" : channel ? "새 정책 버전 저장" : "채널 만들기"}
          </button>
        )}
      </fieldset>
      <p role="alert" className="form-error">
        {error}
      </p>
    </form>
  );
}
function ChannelHistory({ id }: { id: string }) {
  const [data, setData] = useState<{
    history: { id: string; version: number; concept: string }[];
    accounts: { provider: string; state: string }[];
  } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/channels/${id}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [id]);
  return (
    <section className="channel-history">
      <h3>정책 변경 기록</h3>
      {error ? (
        <p role="alert">기록을 불러오지 못했습니다. 채널을 다시 선택하세요.</p>
      ) : !data ? (
        <p role="status">기록 확인 중…</p>
      ) : (
        <>
          <ol>
            {data.history.map((item) => (
              <li key={item.id}>
                <strong>v{item.version}</strong>
                <span>{item.concept}</span>
              </li>
            ))}
          </ol>
          <h3>게시 대상 연결</h3>
          <div className="account-states">
            {data.accounts.map((account) => (
              <div key={account.provider}>
                <strong>
                  {account.provider === "youtube" ? "YouTube" : "Instagram"}
                </strong>
                <span>
                  {account.state === "not_connected"
                    ? "미연결"
                    : "등록 정보 있음 · OAuth 미검증"}
                </span>
              </div>
            ))}
          </div>
          <p className="field-hint">
            실제 계정 인증과 대상 확인은 Phase 5에서 진행합니다. 연결 성공이나
            게시 성공을 표시하지 않습니다.
          </p>
        </>
      )}
    </section>
  );
}
