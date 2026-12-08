# 인스타툰 제작 통합 — 2026-12-08

## 실행 결과

기존 Phase 0 → 인증 → 채널 → FFmpeg 렌더 → 콘셉트 연결 → 영상 검수
(#47 → #48 → #49 → #52 → #54 → #56) 위에서 확장했다.
상품 소개, 정책 버전, 관리자 세션, 영상 검수/수정 요청은 유지한다.
자동 게시/예약은 추가하지 않았다. 별도 DB·GPU·Cloudflare는 추가하지 않았다.

실제 프로젝트 tvckagbauogjbqrqoiey에서 조회한 건수:
상세 스토리 66, 후보 115, 에피소드 6, 콘티 8, 캐릭터 1, 캐릭터 자산 0,
소재 원본 19, 모델 8. 스토리/후보/에피소드/콘티/캐릭터/모델 테이블의
전체 행 지문이 실행 전후 일치했다. 두 Storage 버킷은 public=false를 유지한다.
새 운영 DB migration은 없고 기존 인증과 데이터베이스를 교체하지 않았다.

EP.02의 기존 8컷 콘티로 24초 1080×1920/30fps H.264/AAC MP4를 실제 생성했다.
전체 디코딩과 파일 해시 검증을 통과했다. 한국어 자막은 ASS로 별도 합성한다.
기본 벡터 캐릭터 작화·무음 영상이며 NVIDIA 생성 이미지/음성이 아니다.
실제 경험담이나 수익을 새로 만들지 않았다. EP.00~20 순서를 변경하지 않는다.
원본 콘티가 없는 회차는 자동으로 경험담을 생성하지 않고 제작을 보류한다.

## 관리자 사용

1. 기존 로그인 → `/studio` → 캐릭터 인스타툰 (`/studio/instatoon`).
2. 소재 아카이브/후보 검색 및 페이지 이동, 원본 필드 확인.
3. 확정 에피소드 → 기존 대본·콘티 불러오기. 현재 EP.02에 8컷이 있다.
4. 컷별 기본 작화 장면 선택, 게시글 수정, 기존 채널 선택.
5. 기본 벡터 작화임을 확인한 뒤 MP4 만들기.
6. MP4/게시글 TXT/콘티 JSON 다운로드 및 기존 `/studio/reels`에서 검수.
7. 사용자가 직접 Instagram에 게시한다. 검수 승인은 자동 게시를 실행하지 않는다.

렌더는 기존 `mediaCommand`, `probe`, `sha256`과 FFmpeg를 재사용한다.
검수는 기존 해시 확인/계보/승인·수정 요청/RLS 흐름에 인스타툰 manifest만 추가한다.
기존 쇼핑/해설 manifest의 권리 검사와 narration 요구사항은 완화하지 않았다.
MP4 범위 요청과 다운로드, 게시글은 기존 인증된 미디어 경로를 확장했다.
검수 시 MP4·원본 SVG·게시글·manifest 해시를 다시 확인한다.
컷별 변경으로 새 manifest/영상 해시를 만들 수 있으며 기존 결과를 덮어쓰지 않는다.
`revisionOf`로 기존 수정 요청 계보를 연결할 수 있다. 자연어 AI 자동 수정은 미구현이다.

## NVIDIA 실제 결과 및 차단

### 공용 Secret 확인 — 09:40 UTC 후속

사용자가 지정한 `NVIDIA_AI_API_KEY`를 서버에서 직접 참조하도록 수정했다.
모델별 config.secret_name 및 기존 nvidia-diagnostics는 변경하지 않았다.
공용 Secret이 없거나 유효하지 않으면 중단하며 다른 키/모델로 자동 전환하지 않는다.
앞선 6개 형식 오류는 기존 모델별 Secret 참조의 결과였다. 공용 키 교체가 필요하다는 뜻이 아니다.

운영 gateway v8의 고정 합성 문장 테스트 결과:

- Nemotron 3.5 Bolt E4B: HTTP 200, 실제 응답 2글자, 추론 성공.
- Lightning / Super VL / Nano Omni: HTTP 200으로 인증·호출은 정상,
  16토큰 진단 한도 도달로 최종 텍스트 없음. `token_limit`이며 추론 완료로 집계하지 않음.
- Content Safety: chat completion 경로 HTTP 404. 지원 경로 확인이 필요함.
- Cosmos / Parse / backup 목적 모델: 범용 chat 모델로 임의 호출하지 않음.

키 값과 원본 응답을 출력하지 않았다. 실제 에피소드·캐릭터 정보는 전송하지 않았다.
공용 키 정상 동작은 이미지 생성이나 비공개 대본 생성 승인, 무료 운영 검증을 뜻하지 않는다.
후보 대본 함수는 계속 미배포이며 모델 활성화/DB/버킷 공개 설정도 바꾸지 않았다.
새 자동 테스트 5개는 공용 이름 참조, 다른 키 대체 금지, 값 비노출, 빈 200 응답 성공 오인 방지를 검증한다.

### 무료 모델만 사용 — 후속 지시 반영

운영 gateway v9와 후보 함수 모두 `verified_free === true`인 모델만 호출한다.
false/누락인 모델은 Secret 조회와 NVIDIA 호출 전에 `free_model_not_verified`로 중단한다.
무료 여부를 임의로 true로 바꾸지 않는다. 현재 등록 8개 모두 verified_free=false이므로
추가 추론 호출은 차단 상태다. 위 Bolt 성공은 이 후속 제한 적용 전의 실제 호출 이력이다.
동일한 공용 키 참조를 유지하며 유료 모델·다른 키 자동 전환은 없다.
이 조건의 두 함수 회귀 테스트 2개도 실패 재현 후 통과했다.

### 이전 조사 이력 (공용 Secret 지정 전)

등록 8개 모두 enabled=false / verified_free=false를 유지했다.
기존 `nvidia-diagnostics`는 키별 모델 카탈로그 GET만 수행한다. 추론 검증이 아니다.
실제 결과는 카탈로그 2개 HTTP 200, 나머지 6개 connection_error였다.
새 합성 추론 점검에서 그 6개는 invalid_secret_format으로 확인했다.
사용 가능한 안전성 모델 키의 실제 chat completion 호출은 HTTP 404였다.
parse 모델은 텍스트 completion으로 임의 호출하지 않았다.
따라서 **추론 성공, 무료 운영, AI 대본·AI 이미지 생성 성공은 확인되지 않았다.**
키 값을 출력/추출하지 않았으며 유료 모델·다른 키로 자동 전환하지 않는다.
모델별 Secret 참조 이름은 실제 DB config.secret_name을 그대로 사용한다.
카탈로그의 GLM 이름과 등록 모델 ID 표기도 차이가 있어 사용자 설정 확인이 필요하다.

운영 gateway v3는 인증된 읽기와 `Reply with OK only.` 합성 문장 점검만 제공한다.
비공개 에피소드·캐릭터 내용을 NVIDIA로 전송하지 않는다.
대본 생성 후보 구현 `supabase/functions/instatoon-phase1/production.ts`는 배포하지 않았다.
비공개 자료 전송을 추가한 배포가 자동 승인 검토에서 거부되었기 때문이다.
해당 배포의 승인과 유효한 Secrets, 캐릭터 참조 자산/이미지 모델 확인 전까지
AI 대본·참조 이미지 생성·Vision 일관성 검수는 미완료다. 기본 작화는 이를 대체 완료한 것으로 집계하지 않는다.

## 설정과 실행

기존 `.env.local`, 기존 인증/DB는 보존한다. `.env.example`의 인스타툰 전용 값만 추가한다.
`INSTATOON_WORKSPACE_ID`는 기존 관리자 workspace이며 다른 workspace는 네트워크 전에 거부한다.
서버 전용 bridge token 또는 직접 server key 중 하나만 설정한다. 클라이언트 공개 변수를 쓰지 않는다.
bridge token은 32바이트 난수로 만들고 서버의 private env에만 둔다.
`npm run instatoon:gateway`는 그 SHA-256 pin을 포함한 비공개 배포 파일을 생성한다.
`verify_jwt:false`인 gateway가 매 요청마다 이 별도 비밀 토큰을 검증한다.
미인증 401, 잘못된 토큰 403. allowlist 밖 경로/테이블·SQL·데이터 변경은 거부한다.
토큰 회전은 private env 변경 후 pin 재배포/앱 재시작을 함께 수행한다.
기존 nvidia-diagnostics는 교체하지 않는다. 생성 파일과 `.env.local`은 Git에 포함하지 않는다.

- `npm run instatoon:verify` — 실제 조회 건수와 버킷 비공개 상태 확인.
- `npm run instatoon:verify -- --diagnostics` — 기존 카탈로그 점검(추론 성공으로 집계 금지).
- `npm run instatoon:produce -- --test` — 합성 문장으로 실제 모델 추론 점검.
- `npm run instatoon:produce -- EPISODE_UUID` — 기존 콘티 기반 기본 작화 MP4 생성.
- `npm run check` — 전체 정적 검사·테스트·빌드·production HTTP smoke.
- `REEL_INTEGRATION=1 npx vitest run tests/instatoon-production.test.ts tests/reels.test.ts` — 실제 FFmpeg 회귀.

프록시가 있는 Node 24 환경은 실행 시 `NODE_USE_ENV_PROXY=1`을 사용한다.
키/비밀번호를 명령 인자로 넣거나 로그에 출력하지 않는다.
`private/reels`, `.local`, 실제 스토리/미디어와 브라우저 화면은 Git에서 제외한다.

## 검증 범위

- `npm run check`: 98 passed, 9 skipped (native PostgreSQL 7 + 별도 FFmpeg 2).
- 실제 FFmpeg 회귀: 10/10 통과. 쇼핑/해설 기존 렌더와 새 인스타툰 인코딩/디코딩, 변조 거부 포함.
- 실제 관리자 HTTP/Chromium: 로그인, 기존 EP.02의 8컷, 재생 1080×1920/24초,
  MP4 attachment 다운로드, 게시글 UTF-8, 206 range, 375px 가로 넘침 없음, page error 없음.
- 전용 합성 테스트만 사용하며 실제 경험담을 unit test fixture로 복사하지 않았다.
- 실제 데이터는 위 읽기/렌더 수동 실행에만 사용했다.
- 화면 증거(비공개, Git 제외): `artifacts/instatoon/production-desktop.png`,
  `production-mobile.png`, `review-mobile.png`.
- 실제 iPhone Safari/PWA는 미검증. 브라우저는 Linux Chromium이다.
- 운영 Supabase gateway 배포와 로컬 production 빌드는 별개다.
  공개 앱 호스팅 배포는 기존 대상이 확인되지 않아 수행하지 않았다.
