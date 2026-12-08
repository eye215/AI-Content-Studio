# MVP 작업 목록과 의존성

2026-12-06: **Issue #50 우선**. Phase 1 UI 확장보다 실상품 권리 manifest와 FFmpeg 렌더를 진행한다. [실행 상태](ISSUE-50.md). 아래 기존 작업과 의존성은 유지한다.

기준: docs/IMPLEMENTATION_PLAN.md. MVP는 Phase 0–6, Phase 7–8은 후속 범위다.

2026-12-04: Phase 0 [#47](https://github.com/eye215/AI-Content-Studio/pull/47),
인증 [#48](https://github.com/eye215/AI-Content-Studio/pull/48), 채널/정책
[#49](https://github.com/eye215/AI-Content-Studio/pull/49)는 검증된 draft PR이다.
병합 순서는 #47 → #48 → #49. Phase 1 잔여 #9–#11은 후속이며 상세 증거는 [STATUS](STATUS.md) 참조.

## 진행 규칙

- 각 Issue의 작업 ID를 기능 브랜치와 PR에 연결한다. foundation 이후 권장 브랜치: feat/workspace-auth, feat/channels-policies, feat/rights-ingest, feat/render-manifest, feat/ffmpeg-worker, feat/remotion-templates, feat/review-approval, feat/publish-queue, feat/youtube-publisher, feat/instagram-publisher, feat/analytics-ledger.
- 미병합 공통 기반 위에서 진행하면 stacked PR의 base를 선행 기능 브랜치로 지정하고 의존 PR을 본문에 명시한다. 테스트 통과 전 병합하지 않는다.
- 병렬 가능 표시는 API/manifest/DB 계약을 먼저 합의한 뒤의 범위다. 외부 인증이나 실게시가 되지 않았다는 이유로 로컬 구현을 중단하지 않는다.
- 권리 증빙, 실제 계정 인증, 실제 게시 승인, 비용 승인은 피할 수 없는 인수 게이트다. 그 전까지 실제 지원·게시 성공으로 표시하지 않는다.

## 핵심 경로

```mermaid
flowchart LR
 P0[Phase 0 기반과 데이터 격리] --> P1[Phase 1 인증과 채널]
 P1 --> P2[Phase 2 소재와 권리]
 P2 --> P3[Phase 3 실제 영상 렌더]
 P3 --> P4[Phase 4 검수와 승인]
 P4 --> P5[Phase 5 공식 API 게시]
 P5 --> P6[Phase 6 실측 성과와 수익]
 P0 --> OAuth[OAuth 계약·보안 테스트]
 OAuth --> P5
 P1 --> Ledger[수익 CSV·비용 원장]
 Ledger --> P6
```

## 병렬 작업 범위

| 기반 완료 조건 | 병렬 범위 | 통합 시점 |
|---|---|---|
| P0-02 스택·계약 | P0-03 앱/CI, P0-04 SQL/RLS | P0-05 로컬 실행 |
| P1-01 인증 | P1-02 채널, P1-05 계정 상태 UI | P1-06 캘린더 |
| Phase 1 | discovery/제품 사실, ingest/rights, 대본·VLM·TTS 어댑터 | manifest 계약 및 권리 검증 |
| P3-03 manifest | FFmpeg 워커, Remotion 템플릿, 자막/오디오/표지 | P3-10 실제 영상 QC |
| 스키마/manifest | 검수 UI, 예약·outbox, OAuth 보안 | P4-05 게시 직전 원자적 검사 |
| OAuth+게시 게이트 | YouTube 어댑터, Instagram 어댑터 | reconciliation·identity·실게시 |
| 계정·원장 계약 | analytics, 수익 CSV, 비용 원장 | 통합 대시보드 및 실인수 |

## Phase 0

| Issue | 작업 | 선행 | 병렬 범위 | 인수 증거 |
|---|---|---|---|---|
| [P0-01 #1](https://github.com/eye215/AI-Content-Studio/issues/1) | 저장소·기존 영상 엔진 조사 | 없음 | 독립 / 조사 | 저장소 조사표, 재사용 판단 및 근거 |
| [P0-02 #2](https://github.com/eye215/AI-Content-Studio/issues/2) | 기술 스택·라이선스·공식 API 실현성 ADR | [P0-01](https://github.com/eye215/AI-Content-Studio/issues/1) | 독립 / 문서 | 공식 문서 날짜, scopes, quota, 무료 조건, 불확실성 |
| [P0-03 #3](https://github.com/eye215/AI-Content-Studio/issues/3) | 앱·워커 기반 및 CI 구성 | [P0-02](https://github.com/eye215/AI-Content-Studio/issues/2) | P0-04와 병렬 / 앱 | 클린 설치 후 lint/typecheck/test/build 재현 |
| [P0-04 #4](https://github.com/eye215/AI-Content-Studio/issues/4) | PostgreSQL 스키마·RLS·마이그레이션 | [P0-02](https://github.com/eye215/AI-Content-Studio/issues/2) | P0-03과 병렬 / DB | 다른 workspace read/write/FK 차단; 재실행/롤백/재적용 |
| [P0-05 #5](https://github.com/eye215/AI-Content-Studio/issues/5) | 로컬 배포·0원 예산·복구 결정 | [P0-03](https://github.com/eye215/AI-Content-Studio/issues/3), [P0-04](https://github.com/eye215/AI-Content-Studio/issues/4) | 독립 / 운영 | doctor 명령, 로컬 실행 절차, 예산 0 차단 테스트 |

## Phase 1

| Issue | 작업 | 선행 | 병렬 범위 | 인수 증거 |
|---|---|---|---|---|
| [P1-01 #6](https://github.com/eye215/AI-Content-Studio/issues/6) | 관리자 인증·workspace 격리 | [P0-03](https://github.com/eye215/AI-Content-Studio/issues/3), [P0-04](https://github.com/eye215/AI-Content-Studio/issues/4) | 보안 선행 | T02/T28: 로그인 실패·교차 접근·비밀 노출 차단 |
| [P1-02 #7](https://github.com/eye215/AI-Content-Studio/issues/7) | 채널 CRUD와 보관 처리 | [P1-01](https://github.com/eye215/AI-Content-Studio/issues/6) | P1-05와 병렬 / 채널 | T01/T02: 다른 콘셉트 2개·재시작 후 보존 |
| [P1-03 #8](https://github.com/eye215/AI-Content-Studio/issues/8) | 운영 정책 버전과 콘셉트 프리셋 | [P1-02](https://github.com/eye215/AI-Content-Studio/issues/7) | P1-04와 병렬 / 정책 | T01/T03: 버전 증가·기존 승인 불변 |
| [P1-04 #9](https://github.com/eye215/AI-Content-Studio/issues/9) | 브랜드 자산 관리 | [P1-02](https://github.com/eye215/AI-Content-Studio/issues/7) | P1-03과 병렬 / 브랜드 | 채널 간 자산 격리·업로드/가독성 테스트 |
| [P1-05 #10](https://github.com/eye215/AI-Content-Studio/issues/10) | 계정 연결 상태·채널 매핑 UI | [P1-01](https://github.com/eye215/AI-Content-Studio/issues/6) | P1-02와 병렬 / 연동 UI | T18/T21: 연결 없는 성공 상태·대체 계정 게시 금지 |
| [P1-06 #11](https://github.com/eye215/AI-Content-Studio/issues/11) | 게시 캘린더와 시간대 설정 | [P1-03](https://github.com/eye215/AI-Content-Studio/issues/8), [P1-05](https://github.com/eye215/AI-Content-Studio/issues/10) | 독립 / 캘린더 | T16/T23: timezone 경계·중복 경고 |

## Phase 2

| Issue | 작업 | 선행 | 병렬 범위 | 인수 증거 |
|---|---|---|---|---|
| [P2-01 #12](https://github.com/eye215/AI-Content-Studio/issues/12) | 소재 발견 어댑터 | [P1-03](https://github.com/eye215/AI-Content-Studio/issues/8) | P2-03과 병렬 / discovery | T08: 외부 텍스트를 명령 취급하지 않음; 무상한도 차단 |
| [P2-02 #13](https://github.com/eye215/AI-Content-Studio/issues/13) | 후보 중복 제거·근거 기반 순위 | [P2-01](https://github.com/eye215/AI-Content-Studio/issues/12) | P2-04와 병렬 / 큐레이션 | T04: 동일 출처 중복 발견 회귀 |
| [P2-03 #14](https://github.com/eye215/AI-Content-Studio/issues/14) | 미디어 수집·SSRF·파일 검증 | [P0-04](https://github.com/eye215/AI-Content-Studio/issues/4), [P1-01](https://github.com/eye215/AI-Content-Studio/issues/6) | P2-01과 병렬 / ingest | T07: private IP·redirect·oversize·malformed 차단 |
| [P2-04 #15](https://github.com/eye215/AI-Content-Studio/issues/15) | 권리 증빙·검증·만료 관리 | [P2-03](https://github.com/eye215/AI-Content-Studio/issues/14) | P2-02와 병렬 / rights | T05/T06/T15: 일부 권한/만료/철회 시 차단 |
| [P2-05 #16](https://github.com/eye215/AI-Content-Studio/issues/16) | 제품 사실·제휴 링크 검증 | [P2-01](https://github.com/eye215/AI-Content-Studio/issues/12) | 독립 / 제품 | T09/T13: 미검증 주장·가짜 제휴값 보류 |
| [P2-06 #17](https://github.com/eye215/AI-Content-Studio/issues/17) | 미디어 라이브러리 UI | [P2-03](https://github.com/eye215/AI-Content-Studio/issues/14), [P2-04](https://github.com/eye215/AI-Content-Studio/issues/15) | 독립 / 라이브러리 | 권리 필터·격리·반응형·접근 통제 |

## Phase 3

| Issue | 작업 | 선행 | 병렬 범위 | 인수 증거 |
|---|---|---|---|---|
| [P3-01 #18](https://github.com/eye215/AI-Content-Studio/issues/18) | 근거가 연결된 구조화 대본 | [P2-02](https://github.com/eye215/AI-Content-Studio/issues/13), [P2-05](https://github.com/eye215/AI-Content-Studio/issues/16) | P3-02/P3-04와 병렬 / script | T08/T09/T17: 주입·조작된 주장·유료 실행 차단 |
| [P3-02 #19](https://github.com/eye215/AI-Content-Studio/issues/19) | VLM 샷 분석 어댑터 | [P2-03](https://github.com/eye215/AI-Content-Studio/issues/14) | P3-01/P3-04와 병렬 / VLM | 같은 manifest로 모델 교체·미설정 차단 |
| [P3-03 #20](https://github.com/eye215/AI-Content-Studio/issues/20) | 영상 타임라인 manifest 검증 | [P2-04](https://github.com/eye215/AI-Content-Studio/issues/15) | 렌더 선행 / core | T05/T06/T10: clip 경계·duration·권리 테스트 |
| [P3-04 #21](https://github.com/eye215/AI-Content-Studio/issues/21) | 한국어 TTS·ASR 어댑터 | [P0-02](https://github.com/eye215/AI-Content-Studio/issues/2) | P3-01/P3-02와 병렬 / audio | 한국어 실제 음성 파일·타임코드; 무료 조건 불명확 시 차단 |
| [P3-05 #22](https://github.com/eye215/AI-Content-Studio/issues/22) | FFmpeg 실제 영상 렌더 워커 | [P3-03](https://github.com/eye215/AI-Content-Studio/issues/20), [P3-04](https://github.com/eye215/AI-Content-Studio/issues/21) | P3-06과 병렬 / renderer | T10/T11: ffprobe·재생·1080x1920/30fps·오류 차단 |
| [P3-06 #23](https://github.com/eye215/AI-Content-Studio/issues/23) | Remotion 제품·교육 템플릿 | [P3-03](https://github.com/eye215/AI-Content-Studio/issues/20) | P3-05와 병렬 / templates | T10/T12/T13: 실제 영상 2개·독립 품질 검수 |
| [P3-07 #24](https://github.com/eye215/AI-Content-Studio/issues/24) | 권리 확인 BGM·SFX 믹스 | [P3-04](https://github.com/eye215/AI-Content-Studio/issues/21), [P2-04](https://github.com/eye215/AI-Content-Studio/issues/15) | P3-08/P3-09와 병렬 / audio mix | T05/T06/T11: rights·클리핑·음량 체크 |
| [P3-08 #25](https://github.com/eye215/AI-Content-Studio/issues/25) | 자막 싱크·안전영역·애니메이션 | [P3-03](https://github.com/eye215/AI-Content-Studio/issues/20), [P3-04](https://github.com/eye215/AI-Content-Studio/issues/21) | P3-07/P3-09와 병렬 / captions | T11/T12: 자막 초과·싱크·모바일 가독성 |
| [P3-09 #26](https://github.com/eye215/AI-Content-Studio/issues/26) | 표지·제목·설명·광고 표시 | [P3-01](https://github.com/eye215/AI-Content-Studio/issues/18), [P1-04](https://github.com/eye215/AI-Content-Studio/issues/9) | P3-07/P3-08과 병렬 / metadata | T09/T13/T14: 과장 주장·버전 변경 |
| [P3-10 #27](https://github.com/eye215/AI-Content-Studio/issues/27) | 렌더 재현성·기술 QC·수동 품질 검수 | [P3-05](https://github.com/eye215/AI-Content-Studio/issues/22), [P3-06](https://github.com/eye215/AI-Content-Studio/issues/23), [P3-07](https://github.com/eye215/AI-Content-Studio/issues/24), [P3-08](https://github.com/eye215/AI-Content-Studio/issues/25), [P3-09](https://github.com/eye215/AI-Content-Studio/issues/26) | Phase 3 통합 | T10–T13; 실제 MP4 경로·권리 증빙·수동 점수 기록 |

## Phase 4

| Issue | 작업 | 선행 | 병렬 범위 | 인수 증거 |
|---|---|---|---|---|
| [P4-01 #28](https://github.com/eye215/AI-Content-Studio/issues/28) | 검수함·실제 MP4 플레이어 | [P3-05](https://github.com/eye215/AI-Content-Studio/issues/22), [P1-01](https://github.com/eye215/AI-Content-Studio/issues/6) | P4-04와 병렬 / review UI | T11/T13: QC 실패 시 승인 차단 |
| [P4-02 #29](https://github.com/eye215/AI-Content-Studio/issues/29) | 영상 버전 수정·재렌더 | [P4-01](https://github.com/eye215/AI-Content-Studio/issues/28) | P4-03과 계약 공유 / versioning | T03/T14: 수정으로 승인 재사용 불가 |
| [P4-03 #30](https://github.com/eye215/AI-Content-Studio/issues/30) | 렌더·대상·문구·권리 승인 hash | [P4-01](https://github.com/eye215/AI-Content-Studio/issues/28), [P3-09](https://github.com/eye215/AI-Content-Studio/issues/26) | P4-02와 병렬 / approval | T14/T15: byte/caption/target/rights 변경마다 차단 |
| [P4-04 #31](https://github.com/eye215/AI-Content-Studio/issues/31) | 예약 작업·outbox·lease | [P0-04](https://github.com/eye215/AI-Content-Studio/issues/4), [P1-06](https://github.com/eye215/AI-Content-Studio/issues/11) | P4-01과 병렬 / queue | T16/T19/T23: 동시 실행·리스 복구·timezone |
| [P4-05 #32](https://github.com/eye215/AI-Content-Studio/issues/32) | 게시 직전 권리·예산·중복 검사 | [P4-03](https://github.com/eye215/AI-Content-Studio/issues/30), [P4-04](https://github.com/eye215/AI-Content-Studio/issues/31) | 독립 / gate | T05/T15/T17/T18/T21/T22 |
| [P4-06 #33](https://github.com/eye215/AI-Content-Studio/issues/33) | 일시정지·재시도·오류 운영 UI | [P4-04](https://github.com/eye215/AI-Content-Studio/issues/31), [P4-05](https://github.com/eye215/AI-Content-Studio/issues/32) | 독립 / operations | T18/T19/T20/T22: 실패한 대상만 안전 재시도 |

## Phase 5

| Issue | 작업 | 선행 | 병렬 범위 | 인수 증거 |
|---|---|---|---|---|
| [P5-01 #34](https://github.com/eye215/AI-Content-Studio/issues/34) | OAuth state·PKCE·암호화 토큰 보관 | [P1-01](https://github.com/eye215/AI-Content-Studio/issues/6), [P0-02](https://github.com/eye215/AI-Content-Studio/issues/2) | P5-02/P5-03 공통 선행 / OAuth | T18/T28: CSRF·state 재사용·키없음·토큰 누출 |
| [P5-02 #35](https://github.com/eye215/AI-Content-Studio/issues/35) | YouTube 공식 게시 어댑터 | [P5-01](https://github.com/eye215/AI-Content-Studio/issues/34), [P4-05](https://github.com/eye215/AI-Content-Studio/issues/32) | P5-03과 병렬 / YouTube | T18–T21/T28: fixture 계약; 실게시 전 지원 완료 아님 |
| [P5-03 #36](https://github.com/eye215/AI-Content-Studio/issues/36) | Instagram 공식 릴스 게시 어댑터 | [P5-01](https://github.com/eye215/AI-Content-Studio/issues/34), [P4-05](https://github.com/eye215/AI-Content-Studio/issues/32) | P5-02와 병렬 / Instagram | T18–T21/T28: container·만료·불명확 결과·wrong ID |
| [P5-04 #37](https://github.com/eye215/AI-Content-Studio/issues/37) | 선택적 Upload-Post 어댑터·무료 한도 | [P5-01](https://github.com/eye215/AI-Content-Studio/issues/34) | 선택 / 대체 어댑터 | quota 미검증/초과 차단; MVP 필수 의존성 아님 |
| [P5-05 #38](https://github.com/eye215/AI-Content-Studio/issues/38) | 원격 게시 결과 재조정·중복 방지 | [P5-02](https://github.com/eye215/AI-Content-Studio/issues/35), [P5-03](https://github.com/eye215/AI-Content-Studio/issues/36) | 독립 / reconciliation | T19/T20: 유실 시 두 번째 게시 호출 0회 |
| [P5-06 #39](https://github.com/eye215/AI-Content-Studio/issues/39) | 실계정 identity 확인·활성화 | [P5-02](https://github.com/eye215/AI-Content-Studio/issues/35), [P5-03](https://github.com/eye215/AI-Content-Studio/issues/36), [P1-05](https://github.com/eye215/AI-Content-Studio/issues/10) | 실계정 인증 필요 / identity | T18/T21: 대체 계정·Facebook 게시 0회 |
| [P5-07 #40](https://github.com/eye215/AI-Content-Studio/issues/40) | 승인된 실제 영상의 실계정 게시 검증 | [P3-10](https://github.com/eye215/AI-Content-Studio/issues/27), [P5-05](https://github.com/eye215/AI-Content-Studio/issues/38), [P5-06](https://github.com/eye215/AI-Content-Studio/issues/39), [P4-03](https://github.com/eye215/AI-Content-Studio/issues/30) | 외부 인수 게이트 / publish | T29: 승인·원격 ID·URL·receipt(비밀 제외) |

## Phase 6

| Issue | 작업 | 선행 | 병렬 범위 | 인수 증거 |
|---|---|---|---|---|
| [P6-01 #41](https://github.com/eye215/AI-Content-Studio/issues/41) | 실제 게시물 지표 동기화 | [P5-05](https://github.com/eye215/AI-Content-Studio/issues/38) | P6-03/P6-04와 병렬 / analytics | T24/T25/T30: 실제 조회수 1회·실제 계정 인수 별도 |
| [P6-02 #42](https://github.com/eye215/AI-Content-Studio/issues/42) | 콘텐츠·채널 성과 차트 | [P6-01](https://github.com/eye215/AI-Content-Studio/issues/41) | P6-05와 병렬 / charts | T24/T25: 누적 스냅샷 중복·미수집 0 위장 금지 |
| [P6-03 #43](https://github.com/eye215/AI-Content-Studio/issues/43) | 수익 CSV 미리보기·중복 방지 입력 | [P1-02](https://github.com/eye215/AI-Content-Studio/issues/7), [P0-04](https://github.com/eye215/AI-Content-Studio/issues/4) | P6-01/P6-04와 병렬 / revenue | T26/T27: 중복·잘못된 통화·중간 실패 롤백 |
| [P6-04 #44](https://github.com/eye215/AI-Content-Studio/issues/44) | 비용 원장·예산 예약 | [P0-04](https://github.com/eye215/AI-Content-Studio/issues/4), [P4-05](https://github.com/eye215/AI-Content-Studio/issues/32) | P6-01/P6-03과 병렬 / cost | T17/T27: 0원·동시 예약·확정/예상 분리 |
| [P6-05 #45](https://github.com/eye215/AI-Content-Studio/issues/45) | 통합 대시보드·필터·데이터 신선도 | [P6-02](https://github.com/eye215/AI-Content-Studio/issues/42), [P6-03](https://github.com/eye215/AI-Content-Studio/issues/43), [P6-04](https://github.com/eye215/AI-Content-Studio/issues/44) | 독립 / dashboard | T23–T27/T30: 실제 게시 URL·조회수 확인 |
| [P6-06 #46](https://github.com/eye215/AI-Content-Studio/issues/46) | CSV 내보내기·감사·MVP 인수 회귀 | [P6-05](https://github.com/eye215/AI-Content-Studio/issues/45), [P5-07](https://github.com/eye215/AI-Content-Studio/issues/40) | MVP 최종 게이트 | T01–T30: mock/live 구분·실인수 결과 |

