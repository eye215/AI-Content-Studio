# 영상 확인 · 수정 요청 · 재승인

Issue #55 / PR #54 위의 후속 변경. 자동 생성·게시 전체 완료가 아니다.

## 사용 흐름

`/studio/reels`에서 영상을 재생한다. 바꾸고 싶은 점은 자연어로 적어 **수정 요청**을 누른다.
운영자는 요청 기록에 따라 수정본을 렌더한다. 사용자는 새 수정본을 보고 체크한 뒤 **이 영상 승인**을 누른다.
현재 자동 수정 엔진은 미구현이며 요청 저장을 수정 완료로 표시하지 않는다.
승인 역시 Instagram 게시 성공이 아니다. 외부 업로드 호출은 이 변경에 없다.

채널별로 처음 3개 중 승인한 개수를 표시한다. 동일 영상의 반복 승인, 수정본 계보,
동일한 MP4 해시는 중복 집계하지 않는다. 3개를 채워도 게시 설정을 바꾸지 않는다.
기존 정책의 모든 영상 수동 검수를 유지한다. 자동 게시 전환 UI/서버 경로는 아직 없다.

## 승인 무결성

- 운영자(admin)만 승인. editor는 수정 요청 가능, viewer는 읽기만 가능.
- Origin/세션/워크스페이스 검증, 파일 검사 후 세션을 다시 검증한다.
- POST에서 입력 manifest를 재검증한다. 렌더 ID=정규화 manifest SHA-256이며,
  실제 MP4·원본·음성·권리 증빙·상품 일치 증빙의 해시를 다시 확인한다.
  권리 만료도 재검증한다. JSON의 '검증됨' 문구만 믿고 승인하지 않는다.
- 승인은 정확한 렌더 ID·영상 해시·채널 정책 ID·채널 revision에 연결한다.
  정책/계정 매핑 변경은 기존 승인 및 첫 3개 진행도를 무효화한다.
  향후 게시 worker는 전송 직전에 파일·권리·정책·목적지와 검수 상태를 다시 검증해야 한다.
  이 검수 기록은 기존 provider별 `approvals`/publication manifest를 대신하지 않는다.
- 채널 행 잠금과 expectedRevision으로 동시 요청 중 한 번만 처리한다.
- 수정 요청하면 원본 승인 불가. 다른 해시의 수정본이 필요하다.
  수정본은 동일 채널의 수정 요청 상태인 부모만 연결할 수 있고 분기 중복을 막는다.
- `reel_review_events`는 append-only. 원본 요청/수정본/재승인 기록을 보존한다.
  감사 로그에는 피드백 원문을 복사하지 않는다.
- UI의 영상 확인 체크는 사용자 진술이며 실제 시청 완료를 증명하거나 품질을 자동 판단하지 않는다.

## 수정본 렌더

기존 manifest를 복사하고 `revisionOf`를 수정 요청한 영상의 64자리 render ID로 설정한다.
원본·목소리·자막·컷 등에 요청을 반영하고 관련 해시/권리/타임라인을 함께 갱신한다.
다음 명령으로 출력한다. 원본 산출물은 덮어쓰지 않는다.

```sh
npm run reel -- validate private/inputs/revised-manifest.json
npm run reel -- render private/inputs/revised-manifest.json
```

새 결과는 동일 workspace/channel의 영상 확인 화면에 나타난다. 새 수정본에서 결정을 저장하면
이전 버전을 superseded로 전환한다. 이전 승인이나 같은 MP4를 그대로 재활용할 수 없다.
현재 수정본 생성은 운영자 CLI 경로이며 AI가 자연어 요청을 자동 적용하는 worker는 아직 없다.

## API / 저장소

- `GET /api/reels/:channelId/:renderId/review`: 같은 계보의 요청·승인 이력.
- `POST` JSON `{action:"request_changes",expectedRevision:0,feedback:"..."}`
  또는 `{action:"approve",expectedRevision:0,watched:true}`. 처음 결정은 revision 0.
- `004_reel_reviews` migration: RLS/복합 workspace FK 적용, 이벤트 UPDATE/DELETE 권한 없음.
  운영 서버를 정지하고 `npm run db:migrate` 실행 후 서버 재시작(PGlite 단일 프로세스).
- 주요 차단: `NEW_REVISION_REQUIRED`, `REVIEW_ARTIFACT_CHANGED`,
  `REVIEW_ARTIFACT_UNAVAILABLE`, `REVIEW_SUPERSEDED`, `REVISION_PARENT_INVALID`, `CONFLICT`.

## 재현 검사

```sh
REEL_INTEGRATION=1 npm run check
REEL_PLAYBACK=1 npm run smoke
```

DB 검사는 중복/교차 workspace/권한/정책 변경/이력 보존/수정본 계보를 검사한다.
Native PostgreSQL CI에서 실제 row-lock 경쟁과 이벤트 쓰기 권한을 검사한다.
FFmpeg 검사는 MP4·권리 증빙 변조 시 승인 차단을 확인한다.
선택적 브라우저 smoke는 테스트 패턴을 실제 렌더하고, 수정 요청 → 제목을 바꾼 실제 새 MP4
→ 재승인 → 1/3 진행도를 검증한다. 자연어 자동 수정이나 실상품 영상 제작으로 집계하지 않는다.
테스트 산출물은 제품 라이브러리에 남기지 않는다.

검증 결과(2026-12-06): `REEL_INTEGRATION=1 npm run check` 통과. 로컬 **85 passed / native PostgreSQL 7 skipped**,
lint·secrets·typecheck·build·HTTP smoke 포함. `REEL_PLAYBACK=1 npm run smoke`도 통과:
실제 영상 재생/seek, 수정 요청, 제목을 변경한 새 MP4, 재승인, 1/3 진행도와 이력 확인.
초기 브라우저 검사에서 저장 메시지 직후 화면 갱신 전 버튼 개수를 검사하는 타이밍 오류가 있었고,
화면 갱신 결과를 기다리도록 수정한 뒤 통과했다. 실제 AI 자연어 자동 편집 테스트는 아니다.
