# 개발 진행 상황

2026-12-08: [인스타툰 실제 제작·다운로드 통합](INSTATOON-EXECUTION.md). 기존 EP.02로 24초 MP4를 생성·검증했다. 기본 벡터 작화/무음이며 NVIDIA AI 생성 완료가 아니다. 후속 공용 Secret `NVIDIA_AI_API_KEY` 참조 수정으로 Bolt E4B 실제 추론 성공(HTTP 200/응답 2글자)을 확인했다. 기존 모델별 참조 6개의 형식 오류와 구분한다. 비공개 자료 전송 승인 및 이미지 모델/참조 검증이 남아 AI 대본·참조 작화는 미완료다. 추가 지시로 verified_free=true 모델만 호출하도록 제한했다. 현재 무료 확인 플래그 0개이므로 추가 AI 호출은 차단한다. 자동 게시·새 인프라·운영 DB migration 없음.

2026-12-06 추가: [첫 3개 영상 확인·수정 요청·재승인](REEL-REVIEW.md), Issue #55. 자연어 요청 저장과 수정본 계보/승인 구현. AI 자동 수정 및 실제 게시 완료는 아님.

2026-12-06 후속: [콘셉트별 운영·추천 구현](CONCEPT-OPERATIONS.md). 상품 없는 해설형 렌더, 사이트 계정 매핑, YouTube 근거 기반 추천을 추가 개발 중이며 전체 자동 제작·게시 완료는 아니다.

## 최우선 변경 — 2026-12-06 / Issue #50

현재 작업 브랜치 `feat/issue-50-render`는 #49의 `2fe1c90` 위에 있다.
**기존 아래 Phase별 기록은 이력이며, 다음 개발 순서는 #50이 우선한다.**
권리/상품 일치 manifest → 실제 FFmpeg 렌더 → 인증된 영상 재생 및 Upload-Post
읽기 전용 사전검사를 구현했다. 실상품 소스·권리·한국어 음성·제휴 링크는
사용자 확인 결과 없음. 실제 쇼핑 릴스·게시·AI 제작·수익 전체 완료가 아니다.
재현 명령과 차단 사유: [Issue #50 구현 기록](ISSUE-50.md).

최종 갱신: 2026-12-04 KST (착수 2026-12-03). 기준 main: `ba01fc8`.
현재 브랜치: `feat/channels-policies`. **MVP 미완료. Phase 1 인증·채널 CRUD·정책 버전 구현.**

- [Phase 0 draft PR #47](https://github.com/eye215/AI-Content-Studio/pull/47)
- [Phase 1 인증 draft PR #48](https://github.com/eye215/AI-Content-Studio/pull/48) — #47 위에 쌓은 기능 PR.
- [Phase 1 채널·정책 draft PR #49](https://github.com/eye215/AI-Content-Studio/pull/49) — #48 위에 쌓은 기능 PR.
- [인증 원격 CI 성공](https://github.com/eye215/AI-Content-Studio/actions/runs/47145515644): 58 passed / 0 skipped.
- [채널·정책 코드 25983b0 원격 CI 성공](https://github.com/eye215/AI-Content-Studio/actions/runs/47148268150): **68 passed / 0 skipped**,
  실제 PostgreSQL 17.12 동시 수정/세션 폐기 포함. lint/secrets/typecheck/build/HTTP smoke 성공.
- [코드 commit dfbd964 원격 CI 성공](https://github.com/eye215/AI-Content-Studio/actions/runs/47133959360)
- 원격 Ubuntu/Node 24.22.3/PostgreSQL 17.12: **47 tests passed, 0 skipped**, lint/typecheck/build/HTTP smoke 성공.

## 범위와 실제 상태

기획 문서 5개 전체 검토 완료. MVP 범위 Phase 0–6, Phase 7–8은 후속.
[46개 세부 Issue](https://github.com/eye215/AI-Content-Studio/issues) 등록 완료.
각 Issue의 선행 조건과 병렬 범위는 [ROADMAP](ROADMAP.md)에 연결했다.
원본 기획 문서 5개는 변경하지 않았다.

| 단계 | 상태 | 증거 / 다음 작업 |
|---|---|---|
| Phase 0 | 로컬·원격 검증 완료, PR #47 검토 대기 | #1–#5, 아래 테스트·ADR·DB schema |
| Phase 1 | 진행 중 | #6–#8 구현·검증; #9 브랜드 파일, #10 실제 계정 매핑, #11 캘린더 슬롯은 남음 |
| Phase 2 | 미착수 | #12–#17 소재·권리·미디어 |
| Phase 3 | 미착수 | #18–#27 실제 영상·한국어 음성·FFmpeg/Remotion/QC |
| Phase 4 | 미착수 | #28–#33 버전 승인·큐·예약·게시 게이트 |
| Phase 5 | 미착수 / 실인증 미완료 | #34–#40 OAuth·공식 API·실계정 게시 |
| Phase 6 | 미착수 | #41–#46 실지표·수익·비용·인수 |

## Phase 0 변경과 산출물

- P0-01 (#1): 저장소와 전달된 workspace 조사. 기존 실행 코드/FFmpeg 엔진 없음.
  재사용할 근거가 있는 엔진은 발견하지 못했으며 외부 개인 디렉터리를 탐색하지 않음.
- P0-02 (#2): [ADR 0001](adr/0001-stack-and-provider-feasibility.md).
  Next/Postgres/PGlite, Remotion/FFmpeg/NVIDIA 라이선스, YouTube/Instagram 공식 문서 확인.
  설치 버전은 package-lock에 고정. 무료 개발 접근을 무상 운영 권한으로 오인하지 않음.
- P0-03 (#3): 실행 가능한 Next.js/TypeScript 앱, 모바일/PC 운영 준비 상태 화면,
  API health, 교체 가능한 AI/영상/게시 어댑터 계약, lint/type/test/build/smoke/CI.
  제공자 구현·연결·실제 성과가 없는 상태를 명시. Phase 1 관리자 앱 완료물이 아님.
- P0-04 (#4): PostgreSQL 23개 도메인 테이블, FORCE RLS, workspace 복합 FK,
  최소 권한 역할, 읽기/쓰기 역할 구분, 정책/승인/감사/원장 보존 권한,
  migration checksum/트랜잭션/복구 테스트, 두 콘셉트·두 workspace의 합성 fixture.
  실제 계정/게시/지표/수익 fixture는 제품 DB에 주입하지 않음.
- P0-05 (#5): [로컬 개발·복구](LOCAL_DEVELOPMENT.md), Docker 없이 실제 Postgres 엔진을
  사용하는 로컬 실행, Docker PostgreSQL 전환 구성, 진단 명령, 외부 비용/게시 OFF.
  `.env.local`은 랜덤 로컬 키로 생성하고 기존 파일을 덮어쓰거나 값을 출력하지 않음.

## 실행한 검증

로컬 Windows / Node 26.13.1 / npm 11.20.0.

| 명령 / 검사 | 실제 결과 |
|---|---|
| `npm install --ignore-scripts` | 설치 성공, npm audit 0 vulnerabilities (착수 시점) |
| `npm run setup` | Git 제외 `.env.local` 생성, 외부 계정 미연결 |
| `npm run db:migrate` | `.local/database`에 실제 PGlite schema 생성 성공 |
| `npm run check` | lint → 비밀/비공개 파일 검사 → typecheck → 43개 테스트 통과 → build → HTTP smoke 통과 |
| `npm test` | 43 passed / 4 skipped. skip 4개는 Docker 없는 로컬의 native PostgreSQL 전용 테스트 |
| 원격 CI `npm ci` / `npm test` | 클린 설치 성공, 실제 PostgreSQL 17.12 통합을 포함해 47 passed / 0 skipped |
| RLS/FK/권한 회귀 | workspace 격리, viewer 쓰기 거부, context 해제, 교차 FK 거부, 정책 불변, Facebook provider 거부, DELETE 금지, job 중복 방지 |
| 비용·권리·승인 계약 | unknown 비용/예산 초과 차단, 권리 범위/만료/철회, 계정 불일치, hash 변경, 원격 결과 불명확 시 재조정 요구 |
| 어댑터/오류 경계 | 미설정·라이선스 미확인·test fixture 외부 실행·Phase 0 publish 차단, upstream 오류·민감 필드 마스킹 |
| migration 회귀 | 같은 checksum 재실행, 빈 disposable DB down/up, 금융/감사/미디어 보존 시 down 거부 |
| production HTTP smoke | 새 빈 DB migration 후 Next production 서버 구동; `/` 200, `/api/health` ready/200/no-store, 보안 헤더, 게시 API 404, 허위 데이터 없음 |
| 브라우저 1440×900 / 390×844 | 페이지 정상 표시, 본문 가로 넘침 없음, 모바일 anchor 탐색 성공, console error 없음 |
| `npm run doctor` | FFmpeg/ffprobe/Docker 미설치, 실제 게시 불가·계정 미연결·MVP 미충족을 명시 |

브라우저 확인 스크린샷은 Git 제외 `artifacts/ui/phase0-desktop.jpg`,
`artifacts/ui/phase0-mobile.jpg`에 있다. 화면 검증은 실제 영상 산출물 증거가 아니다.
`tests/postgres.test.ts`의 native PostgreSQL 4개 검사는 위 CI 서비스에서 실제 실행·통과했다.
Compose 운영 복구 훈련은 미실행. Windows 클린 설치 재검증 중 실행 중인 개발 서버가
SWC 바이너리를 잠가 첫 `npm ci`가 EPERM으로 실패했다. 작업 서버를 종료한 후 재설치로 복구했다.
라이브 서버 실행 중 dependency 디렉터리를 재설치하지 않는다.

## Phase 1 관리자 인증 (#6)

- `feat/workspace-auth`: 단일 운영자 CLI 초기화/교체, 실제 workspace/admin membership,
  scrypt hash, 서명된 HttpOnly cookie, DB 세션 hash·폐기·RLS, 8시간 만료.
- `/login`, 보호된 `/studio`, 로그인/로그아웃/세션 API. 모든 변경 요청의 정확한 Origin 확인,
  세션·현재 membership/role을 데이터 transaction에서 확인. 인증 값/개인 정보 응답 제외.
- 로컬 **53 tests passed / native PostgreSQL 5 skipped**, lint/secrets/typecheck/build 성공.
  실제 production HTTP 로그인 실패/성공, 보호 화면, Origin 거부, 로그아웃 및 cookie replay 거부 통과.
- HTTP 검사에서 API/화면 bundle별 PGlite 중복 연결을 발견하고 프로세스 전역 공유로 수정했다.
  재검사 통과. 동적 인증 파일의 build tracing 경고도 해결하고 비공개 디렉터리 trace 제외를 추가했다.
- 관리자 비밀번호는 Git 제외 로컬 파일에만 생성하며 콘솔에 출력하지 않는다.
  저장/복구 및 단일 프로세스 rate limiter의 범위는 [AUTHENTICATION](AUTHENTICATION.md)에 기록했다.
- 다중 관리자·SSO·공개 다중 인스턴스 인증, 향후 워커/스토리지 기능의 검증은 미완료다.

## Phase 1 채널과 정책 (#7–#8)

- 실제 DB 채널 생성/조회/수정/보관 API와 모바일·PC 관리자 폼.
  생활용품 큐레이션 ‘발견.zip’ / 생활 정보 해설 ‘알아두는 생활’ 프리셋을 제공한다.
- 콘셉트·타깃·언어·톤·키워드·금지 주제·색상·폰트 설정·템플릿·수익화·시간대·요일/시각 저장.
  정책 변경은 새 row/version과 active pointer를 기록한다. 기존 content의 policy_id는 유지한다.
- revision + SELECT FOR UPDATE로 동시 수정의 덮어쓰기를 거부(409). 생성/변경/보관을 같은
  transaction에서 감사 기록으로 남긴다. viewer/교차 workspace/임의 게시 활성화 입력은 차단한다.
- 보관 시 정책/콘텐츠/감사 기록을 보존하며 정책 수정은 차단한다. DELETE API는 없다.
- 로컬 **62 passed / native PostgreSQL 6 skipped**. lint/secrets/typecheck/build와 production HTTP smoke 통과.
  실제 HTTP로 두 채널 생성, 정책 v2/기록, stale edit 409, Origin 거부, DELETE 405를 검증했다.
- 원격 Ubuntu/Node 24.22.3/PostgreSQL 17.12: **68 passed / 0 skipped**.
  non-owner runtime 세션 폐기와 실제 동시 transaction의 행 잠금/409를 확인했다.
- **실제 로컬 DB에 브라우저 UI로 두 콘셉트를 생성했다.** 모바일에서 발견.zip 정책 v2를 저장했고,
  서버 종료·재시작 후 브라우저 reload에서도 두 채널과 v1/v2 보존을 확인했다. fixture 주입이 아니다.
- 1440×900 / 390×844에서 가로 넘침 없음, 브라우저 console error 없음.
  Git 제외 화면 증거: `artifacts/ui/phase1-desktop.jpg`, `artifacts/ui/phase1-mobile.jpg`.
- #9의 로고/폰트 파일 업로드·권리/비공개 저장, #10의 OAuth 대상 식별·활성화·만료 흐름,
  #11의 예약 캘린더/DST·중복 슬롯은 미구현이다. 현재 시간/요일 설정은 예약이나 작업을 만들지 않는다.
- 정책 참조 보존은 실제 DB로 검사했으나, 실제 승인된 렌더·게시와의 전체 회귀는 Phase 3–5 이후 필요하다.
  SNS 연결은 미연결/등록 미검증으로 표시하며 성공·조회수·수익을 만들지 않는다.

## 테스트 계획과 구별

현재의 자동 검사는 Phase 0 기반 계약과 Phase 1 인증·채널 기능을 검증한다. T01–T28 전체 기능을 완료했다는 뜻이 아니다.
Phase 0의 합성 SQL fixture는 T01 증거로 사용하지 않았다. 현재 T01 채널 생성·재시작 보존은
Phase 1 실제 관리자 UI/DB로 확인했다. manifest 검증은 T10의 MP4가 아니다.
실제 렌더/QC/검수/예약/게시/분석에 맞는 기능별 회귀는 후속 Phase에 추가해야 한다.

## 비용·연동·MVP 인수 게이트

외부 유료 API 호출 0회, 결제/구독/유료 배포 없음. 기본 외부 월 예산 0원.
Facebook 게시 요청 없음, 기존 SNS 계정 변경 없음. 미설정/실패를 성공으로 표시하지 않음.

| MVP 항목 | 상태 / 필요한 증거 |
|---|---|
| 서로 다른 2개 콘셉트 관리자 생성 | 완료; 실제 UI 생성·모바일 정책 수정·서버 재시작 보존 확인 |
| 권리 확인된 실제 영상 소스 | 미제공·미검증; 원본과 상업/편집/배포/플랫폼 권리 증빙 필요 |
| 한국어 음성·자막·고품질 9:16 MP4 2개 | 미완료; Phase 3 렌더 엔진·실제 footage·품질 검수 필요 |
| 실계정 연결과 승인 게시 | 미완료; OAuth identity·권한 확인과 구체적인 영상/계정/문구/공개범위 승인 필요 |
| remote ID와 게시 URL | 없음. 실제 업로드 성공 확인 전 published 금지 |
| 실제 조회수 1회 동기화 | 없음. Phase 6에서 제공자 응답·시각·정의를 기록해야 함 |
| 수익 / 비용 | 원장 schema만 존재. 실제 수익 미수집은 null; 운영 집계 미구현 |

## 다음 PR 순서

1. Phase 0 foundation PR #47 검토. 원격 CI는 통과했으며 draft를 자동 병합하지 않음.
2. #48 인증 PR 및 그 위의 채널/정책 기능 PR 검토. 자동 병합하지 않음.
3. #9 브랜드 비공개 자산/업로드 제한 → #10 계정 매핑 상태 → #11 캘린더 슬롯·시간대 회귀.
4. Phase 1 잔여 기능 후 소재·권리·실제 영상·검수·공식 API·실측 분석 순으로 진행.

현재 로컬 기능 개발에는 추가 로그인 요청이 필요하지 않다. 미디어 권리 증빙,
실계정 OAuth 인증, 실제 게시 승인은 해당 기능이 준비된 최종 단계에서만 요청한다.
