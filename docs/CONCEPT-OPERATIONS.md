# 콘셉트별 운영 및 인기 영상 추천

2026-12-06. #50과 PR #52 위의 후속 구현. 전체 자동 제작·배포 MVP는 아직 미완료다.

## 실제 실행 경로

로그인 → `/studio/operations` → 저장된 콘셉트 선택.

- **인기 영상 분석·추천**: 채널의 주제 키워드 최대 3개로 공식 YouTube search.list를 조회한다.
  최근 30일, 한국 지역, 채널 언어, 조회수 정렬, 최대 20개. CC 필터는 선택사항이다.
  videos.list에서 실측 views/likes/comments/license를 읽고 관련 키워드가 없는 후보와
  금지 주제가 포함된 후보는 제외한다. 전체 YouTube 인기 순위가 아닌 검색 후보 분석이다.
- DB `candidates`에 `youtube:<videoId>` fingerprint로 upsert, 관측 시각과 원천 지표 보존.
  같은 채널에서의 이전 관측으로 최근 증가량을 계산한다. 최초 관측은 증가량 null.
  누락된 반응/수익/제작 비용은 null. 게시 이후 일평균 조회는 최근 상승세와 구분한다.
- 추천 점수는 키워드 적합성(40), 조회 속도 신호(35), 좋아요 비율(15), 최근성(10)의
  공개 휴리스틱이다. 실제 수익이나 성공 확률이 아니다. CC 표시도 canReuse=false,
  권리·독창적 대본·비용 검수 필요 상태를 유지한다. 사실 분석/VLM 분석을 했다고 표시하지 않는다.
- 최초 검색도 `jobs`에서 workspace 행 잠금으로 예약한다. 24시간당 최대 5회, 채널별
  1분 쿨다운. 오류도 소비한 할당으로 유지한다. 다른 앱이 같은 API 프로젝트 quota를
  사용하는 경우 전체 잔여량을 보장하지 않으며 upstream 403이면 중단한다. 자동 재시도 없음.
- 검색 결과는 현재 채널 policyId와 일치하고 최근 30일 관측된 것만 표시한다.
  정책 변경 중 반환된 결과는 저장 거부한다. 기간이 지난 데이터 자동 삭제는 미구현이다.

## 계정 연결

사이트 서버 `UPLOAD_POST_API_KEY`로 기존 프로필 목록과 계정 상태를 조회한다.
`default / balgyeon_zip`은 ChatGPT 커넥터에서 이미 연결이 확인된 계정이다.
서버 키 미설정은 SNS 연결 해제가 아니며, 화면에 이를 명시한다.

- 이미 연결된 Instagram은 매핑만 수행한다. 고정 외부 ID가 없으면 매핑 차단.
- 미연결 기존 프로필은 공식 연결 화면 URL을 생성한다. `preserve_settings=true`,
  `platforms=[instagram]`으로 기존 설정을 보존한다. 프로필 생성/결제/다른 SNS 게시 없음.
- 서버에서 실조회한 목적지만 매핑하며 임의 external ID를 클라이언트에서 받지 않는다.
- 기존 social_accounts/channel_accounts/audit_logs를 재사용한다. 토큰은 DB에 넣지 않는다.
  단일 운영자 서버 키는 초기화한 owner의 workspace/user만 사용할 수 있다.
- workspace+channel 행 잠금/revision 검사. 한 Instagram 계정을 서로 다른 콘셉트에
  동시에 매핑하지 않는다. 변경 시 기존 매핑은 inactive로 보존하고 게시 설정은 OFF 유지.
- 연결은 검수/승인이 아니다. 게시 API, 자동 게시, 예약, 키 입력 UI는 이 증분에 없다.

```dotenv
# 서버 비공개 환경변수나 .env.local에 설정. Git/채팅에 키를 넣지 않는다.
UPLOAD_POST_API_KEY=
YOUTUBE_API_KEY=
```

YouTube 검색 키는 공개 영상 통계용이다. YouTube에 게시하도록 연결하는 OAuth와 별개다.
계정 가입/인증은 사용자가 수행한다. 이 구현은 기존 Upload-Post 프로필을 사용하며
무료 프로필 한도를 늘리거나 신규 SNS 계정을 자동 가입하지 않는다.

## 상품 없는 제작

기존 `concept` 생략 manifest는 shopping으로 유지한다.
`concept: commentary`에는 product/affiliate/source.productId/source.match를 넣지 않는다.
대신 `editorial.thesis`, `editorial.facts[{text,evidenceUrl}]`, `editorial.originalContribution`을
입력하고 `timeline.template=educational-explainer`로 지정한다. 광고 없는 해설은 disclosure="".
원본과 음성의 상업·편집·재게시 권리 증빙/해시/만료 검증은 그대로 적용한다.

계정 정보는 render manifest의 필수 조건이 아니다. 채널/workspace ID는 파일 격리에 필요하다.
독창성 필드의 입력 검사는 실질적인 사실 검증/저작권 판단/수익화 심사를 대체하지 않는다.
현재 renderer는 권리 확보 영상 입력을 편집한다. AI 원본 영상 생성 어댑터는 아직 미구현이다.

## 공개 검색 참고 사례 (API 실측 랭킹 아님)

2026-12-06 웹 검색에서 [생활 꿀팁 10가지](https://www.youtube.com/watch?v=UNe6QuuDfkc)가
노출됐다. 인덱스는 약 4주 전 수집된 것으로 표시했으며 약 144만 조회/1.7만 좋아요를
제공했다. 최신 증가율·수익·권리는 확인하지 못했으므로 제품 DB나 live 통계로 입력하지 않았다.
이 형식에서 검토할 소재는 주방 수납/보관의 실제 비교와 원리 해설이다. 조회수가 높다는
이유로 위험한 생활 팁을 사실 검증 없이 재생산하거나 해당 영상을 다운로드하지 않는다.

## 검증 및 한계

`REEL_INTEGRATION=1 npm run check`, 선택적 `REEL_PLAYBACK=1 npm run smoke`.
테스트는 외부 API 계약을 모의하지만 DB/권한/중복/쿨다운은 실제 PGlite에서 검증한다.
쇼핑과 상품 없는 해설 각각 실제 FFmpeg MP4를 생성·디코딩한다. 소재는 테스트 패턴이며
실상품 또는 실제 해설 완성품으로 집계하지 않는다. 환경에는 두 서버 키가 없어 실 API E2E는 미검증.

공식 계약 확인:
- https://developers.google.com/youtube/v3/docs/search/list
- https://developers.google.com/youtube/v3/docs/videos/list
- https://docs.upload-post.com/api/user-profiles
- https://support.google.com/youtube/answer/1311392?hl=ko

다음 필수 단계: 실 키로 사이트 내 조회·매핑 확인, 허가 소스 확보 및 사실/권리 검수,
한국어 AI 대본·TTS 실생성, 승인 hash·원자적 게시 outbox·Upload-Post 업로드/상태 재조정,
예약과 실측 수익. 이 기능이 구현되기 전 계정 연결만으로 자동 배포된다고 표시하지 않는다.

검증 결과(2026-12-06): `REEL_INTEGRATION=1 npm run check` 성공 — **79 passed / native PostgreSQL 6 skipped**,
쇼핑/해설 실제 렌더·전체 디코딩, lint/secrets/typecheck/build/production HTTP smoke 포함.
`REEL_PLAYBACK=1 npm run smoke` 성공 — Chromium 실제 재생/seek 및 운영 화면의 미설정 안내 확인.
스크린샷은 Git 제외 `artifacts/reel-regression/operations.png`. 관련 Issue #53.
