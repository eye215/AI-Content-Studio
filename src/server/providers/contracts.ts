import { costBlockers } from "../../domain/gates";
import { StudioError } from "../errors";

export type Capability =
  | "llm"
  | "vlm"
  | "tts"
  | "asr"
  | "render"
  | "publish"
  | "analytics"
  | "discovery";
export interface ProviderAdapter<Input, Output> {
  id: string;
  model: string;
  capability: Capability;
  healthcheck(): Promise<{
    configured: boolean;
    mode: "local" | "remote" | "fixture";
  }>;
  estimate(input: Input): Promise<{
    amountMinor: number | null;
    currency: string;
    pricingVersion: string | null;
  }>;
  license: { state: "verified" | "unverified"; evidence: string | null };
  run(
    input: Input,
    signal: AbortSignal,
  ): Promise<{
    output: Output;
    usage: Record<string, number>;
    provenance: { model: string; version: string };
  }>;
  cancel?(jobId: string): Promise<void>;
}

export async function runAdapter<I, O>(
  adapter: ProviderAdapter<I, O>,
  input: I,
  signal: AbortSignal,
) {
  const health = await adapter.healthcheck();
  if (!health.configured) throw new StudioError("PROVIDER_NOT_CONFIGURED");
  if (health.mode === "fixture" && process.env.NODE_ENV !== "test")
    throw new StudioError("FIXTURE_PROVIDER_FORBIDDEN");
  if (adapter.license.state !== "verified" || !adapter.license.evidence)
    throw new StudioError("PROVIDER_LICENSE_UNVERIFIED");
  const estimate = await adapter.estimate(input);
  const blockers = costBlockers(estimate.amountMinor);
  if (blockers.length) throw new StudioError(blockers[0]);
  if (adapter.capability === "publish")
    throw new StudioError("PUBLICATION_UNAVAILABLE_PHASE_0");
  if (signal.aborted) throw new StudioError("JOB_CANCELLED");
  return adapter.run(input, signal);
}

/** No production implementation is advertised as connected or supported yet. */
export function providerReadiness() {
  return [
    {
      id: "youtube",
      name: "YouTube",
      capability: "publish",
      state: "unconfigured",
      note: "공식 API 구현·계정 인증·실게시 검증 대기",
      issue: 35,
    },
    {
      id: "instagram",
      name: "Instagram",
      capability: "publish",
      state: "unconfigured",
      note: "공식 API 구현·계정 인증·실게시 검증 대기",
      issue: 36,
    },
    {
      id: "local-open-model",
      name: "로컬 오픈 모델",
      capability: "llm",
      state: "planned",
      note: "모델·라이선스·장비 검증 대기",
      issue: 18,
    },
    {
      id: "nvidia",
      name: "NVIDIA",
      capability: "vlm",
      state: "disabled",
      note: "무료 운영 조건 및 모델 라이선스 확인 전 실행 차단",
      issue: 19,
    },
    {
      id: "ffmpeg",
      name: "FFmpeg",
      capability: "render",
      state: "planned",
      note: "실제 footage 렌더 워커 구현 대기",
      issue: 22,
    },
    {
      id: "remotion",
      name: "Remotion",
      capability: "render",
      state: "planned",
      note: "실제 footage 템플릿·라이선스 확인 대기",
      issue: 23,
    },
  ] as const;
}
