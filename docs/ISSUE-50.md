# Issue #50: 실제 릴스 제작 실행 트랙

2026-12-06. **MVP 미완료**. PR #47 → #48 → #49 브랜치의 조상 관계를 확인하고
`feat/channels-policies`의 `2fe1c90` 위에 구현했다. 기존 인증, 채널, 정책, RLS와
5개 원본 기획 문서를 보존한다. 기존 Issue #1–46을 닫거나 대체하지 않는다.

## 실행되는 기능

- 기존 `renderManifestSchema`, `rightsBlockers` 재사용. 국내 상품/사실 근거/제휴 URL,
  동일 상품 검수 기록, 원본·음성·권리 증빙의 경로/해시를 받는 엄격한 manifest.
- 상업·편집·재배포·Instagram/KR·만료 검증. 증빙 파일과 상품 일치 검수 파일이
  실제 존재하고 해시가 일치해야 렌더. **해시 일치는 법적 권리의 자동 판단이 아니다.**
  신뢰된 운영자 CLI 입력이며 운영자가 증빙 내용을 확인해야 verified로 변경할 수 있다.
- 1개 실제 원본의 여러 구간 컷 편집, 권리 확보 한국어 음성 입력, ASS 한국어 자막,
  브랜드·첫 3초 제목·광고 표시, 원본 기반 첫 프레임 표지. 속도 변경 없음.
  영상 비율은 패딩으로 보존하여 제품을 자르거나 합성하지 않는다.
- FFmpeg subprocess(shell 없음), 로컬 파일 프로토콜 제한, 파일 스냅샷/해시,
  512 MiB 입력 제한, 명령 5분 제한. 외부 URL은 출처 기록이며 다운로드하지 않는다.
- 1080×1920/30fps/H.264/yuv420p/AAC/15–30초 MP4, faststart, ffprobe 및 전체 디코딩 QC.
  같은 manifest 중복/동시 렌더는 원자적 디렉터리 생성으로 차단. 실패 receipt 보존.
- `/studio/reels`에서 인증/현재 workspace 및 채널 RLS 확인 후 MP4 재생.
  HTTP Range/seek, 잘못된 범위 416, 타 채널 404, 미인증 401.
- Upload-Post 읽기 전용 REST 사전검사: 환경변수 키, 타임아웃, redirect 거부,
  무료 요금제/잔여 한도/자동 결제/프로필/handle/고정 외부 ID 검증. 개인정보 응답 미출력.
  **게시 POST·예약·승인 저장·중복 게시 원장은 아직 구현하지 않았다.**

## 재현

Node >=22.13, FFmpeg/ffprobe(libx264, AAC, libass), Noto Sans CJK KR 폰트가 필요하다.
이 환경은 Debian FFmpeg 7.1.5(GPL enabled), 시스템 Noto CJK를 사용했다.
FFmpeg [법적 안내](https://ffmpeg.org/legal.html), Noto CJK [OFL](https://github.com/notofonts/noto-cjk/blob/main/LICENSE).
바이너리/폰트를 저장소에 재배포하지 않는다. 한국어 TTS/LLM 서비스는 호출하지 않았다.
NVIDIA의 개발 API 접근은 무상 상업 운영 허가로 간주하지 않으며, 기존 ADR의 라이선스 게이트를 유지한다.

```sh
npm ci
npm run setup
npm run owner:init
npm run build
npm start
```

기존 관리자에서 채널을 만들고 실제 workspace/channel UUID를 사용한다.
`docs/reel-manifest.example.json`을 `private/manifest.json`으로 복사한다.
예제는 의도적으로 pending/false/0 해시라 실행 차단된다. 실제 URL·권리 문서·
검수자·검수 결과·SHA-256·음성 길이·자막 시각을 채워야 한다. 증빙 확인 없이
예제의 verified 플래그만 변경해서는 안 된다.

```sh
mkdir -p private/inputs
# 권리 확보 source.mp4, voice.wav, source-rights.txt, voice-rights.txt,
# product-match.txt를 private/inputs 아래 저장. sha256sum으로 각 해시 기록.
npm run reel -- validate private/manifest.json
npm run reel -- render private/manifest.json
# 브라우저에서 로그인 후 /studio/reels
npm run upload-post:check
```

음성은 타임라인 전체 길이와 ±250ms 이내여야 한다. 무음 패딩으로 긴 오차를 숨기지 않는다.
자막 타임코드는 입력 녹음과 사람이 확인해야 하며 자동 강제 정렬/ASR은 아직 없다.
결과: `private/reels/<workspace>/<channel>/<manifest-sha256>/`의 `video.mp4`,
`cover.jpg`, `captions.ass`, `manifest.json`, `receipt.json`, 증빙 스냅샷.
실패 시 `failure.json`; 재시도는 원인을 수정한 새 manifest로 진행한다.
같은 입력의 실패 디렉터리는 검토 후 운영자가 별도 보관해야 재시도할 수 있다.
비공개 입력/출력은 Git 제외. render CLI는 신뢰된 로컬 운영자 전용이고 DB 쓰기 API가 아니다.

`.env.local` 또는 환경변수에 `UPLOAD_POST_API_KEY`, `UPLOAD_POST_PROFILE=default`,
`UPLOAD_POST_INSTAGRAM_HANDLE=balgyeon_zip`, `UPLOAD_POST_INSTAGRAM_ID`를 설정한다.
키를 채팅/커밋에 넣지 않는다. 마지막 ID는 GET profiles의 Instagram `username` 값을
실제로 확인해 매핑해야 하며 handle로 추측하지 않는다. 사전검사 통과도 게시 승인이 아니다.

## 실계정 관측과 차단 사유

2026-12-06 Upload-Post 연결 도구의 읽기 전용 실응답:
`default` / Instagram `balgyeon_zip`, reauth_required=false, blocked=false.
Default 무료 플랜, uploads used=0 / limit=10 / remaining=10, auto_upgrade_enabled=false.
계정 이메일·사진·토큰을 문서/코드에 저장하지 않는다. 응답에 고정 Instagram ID는 없어
`STABLE_ACCOUNT_ID_UNVERIFIED`이다. 실행 환경의 REST API 키도 미설정이다.
읽기 API는 업로드 quota를 소비하지 않는다고 공식 문서가 명시한다.

공식 계약 확인일 2026-12-06:
- https://docs.upload-post.com/api/current-user — GET `/api/uploadposts/me`
- https://docs.upload-post.com/api/user-profiles — GET `/api/uploadposts/users`

사용자는 실제 상품/제휴 링크·허가 영상·음성·권리 증빙 보유 여부에 **없음**으로 답했다.
따라서 실제 제품 소스·권리·제휴 링크·한국어 녹음·검수 승인 미확보 상태다.
실제 상품 릴스 및 게시 ID/URL·성과·수익은 없다. 테스트 패턴/사인파를
한국어 음성이나 실상품 영상으로 표시하지 않는다. 다른 SNS 게시 호출도 없다.

## 검증 및 다음 구현

```sh
REEL_INTEGRATION=1 npm run check
# Playwright와 Chromium이 설치된 개발 환경에서만:
REEL_PLAYBACK=1 npm run smoke
```

렌더 회귀는 합성 테스트 패턴 + 사인파이며 production media가 아니다.
산출물은 `artifacts/reel-regression/video.mp4`, `cover.jpg`, `receipt.json`.
브라우저 회귀는 disposable DB와 임시 테스트 라이브러리만 사용하고 종료 시 삭제한다.
스크린샷 `artifacts/reel-regression/player.png`는 선택적 재생 검사 결과다.

남은 구현: 허가 소스 검색/다운로드 및 상품·제휴 실검증, 근거 기반 AI 대본/분석,
상업 사용 조건 확인된 한국어 TTS/정렬, DB 작업·승인·게시 outbox/원자적 quota/재조정,
실제 Instagram 게시/예약 및 성과·수익 수집. 현재 PR은 렌더 단계의 실행 가능한 증분이다.

실행 결과(2026-12-06, Cloud Linux):
- 기존 #49 baseline `npm run check` 통과.
- `REEL_INTEGRATION=1 npm run check`: **70 passed / 6 skipped**. skip은 native PostgreSQL 전용이며
  로컬 PostgreSQL 미설정. 실제 FFmpeg 렌더 포함. CI는 기존 PostgreSQL 서비스와 렌더 의존성을 설치한다.
- 첫 통합 검사에서 Next의 ProcessEnv 타입 확장 오류를 수정했다.
- 빌드의 전체 프로젝트 tracing 경고는 렌더 CLI와 미리보기 파일 유틸 분리로 수정했다.
  최종 `npm run build` 성공, 해당 경고 없음.
- `REEL_PLAYBACK=1 npm run smoke`: 인증된 관리자 화면에서 Chromium 실제 MP4 재생,
  1080×1920 확인, 8초 seek 성공. 보호 경로/Range/기존 인증·채널 회귀도 통과.
- 최종 관련 단위 검사 7 passed / opt-in render 1 skipped; 렌더는 앞선 전체 검사에서 실행했다.
- lint/secret scan/diff check 통과. 예제 manifest는 권리·상품 미검증 사유로 의도대로 종료 코드 1.

## 연결 도구 및 YouTube 소스 조사 후속

2026-12-06 사용자는 YouTube 재사용 가능 소스를 직접 발굴하고 연결된 제작 도구도 활용하도록 지시했다.
보유 소스 없음은 외부 발굴 불가를 의미하지 않는다. 소스 검색은 계속 필요한 구현이다.

- BlitzReels 실제 계정 조회: free/trial active, AI 10 credits 중 0 사용,
  export 3회 중 0 사용, 720p만 허용, watermarkRequired=true. 생성/편집 도구는 연결돼 있다.
  한국어 전용 voice는 반환된 목록에서 확인하지 못했고, 상업 이용 조건/정확한 생성비용은
  아직 확인되지 않았다. 생성 호출·크레딧 소비·유료 전환 없음.
- Video Generator 플러그인은 실제 영상 렌더가 아닌 외부 생성 페이지 링크 생성 기능이다.
- 최종 1080×1920은 로컬 FFmpeg 경로를 사용한다. BlitzReels 무료 export를 규격 충족으로 표시하지 않는다.
- YouTube 공식 CC 안내: https://support.google.com/youtube/answer/2797468
  CC BY는 조건 준수 시 재사용 가능한 경로다. 검색 결과만으로 권리를 검증하지 않는다.
- 검색 후보 https://www.youtube.com/watch?v=VbGE6BqixWA (주방 정리) 및
  https://www.youtube.com/watch?v=RzqEdhTBOQM (주방 도구): 검색된 설명의 CC 문구는
  **배경 음악에 대한 표기**였다. 영상 전체의 재사용 라이선스는 확인하지 못했으므로
  다운로드/렌더 소스로 승인하지 않았다. 공개 영상 또는 음악 CC 문구만으로 자동 승인 금지.

원격 코드 CI: https://github.com/eye215/AI-Content-Studio/actions/runs/47616651759 — success.
제출 PR: https://github.com/eye215/AI-Content-Studio/pull/52, 코드 commit d5e1bdb.
