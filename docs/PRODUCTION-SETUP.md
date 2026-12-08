# 기존 Cloudflare 운영 연결 — 2026-12-08

현재 목표는 아이폰에서 기존 URL에 로그인하고 세 브랜드의 실제 콘텐츠를 사용하는 것이다. 로컬 테스트, PR, 기본 벡터 초안은 완료 기준이 아니다. 신규 기능과 인프라 확장은 중단한다.

## 현재 확인된 상태

- PR #60의 통합 UI는 main에 병합됐다. 공개 URL은 아직 구형 화면이고 관리자 초기 설정이 필요하다.
- 이 변경은 기존 `ai-content-studio` Worker를 대상으로 OpenNext 빌드와 Wrangler 설정을 추가한다. R2, KV, D1, 이미지 유료 바인딩, 새 Worker/DB는 만들지 않는다.
- 앱의 기존 owner 해시 레코드를 서버 Secret `STUDIO_OWNER_JSON`에서 읽도록 수정한다. 원래 파일 방식과 DB 세션 만료·철회, RLS는 유지한다. 평문 비밀번호를 Secret 레코드로 받지 않는다.
- Worker에서 실행 불가능한 FFmpeg 요청은 명시적으로 차단하고 합성 버튼에 사유를 표시한다. 기존 Node 렌더러는 보존한다. 이 차단은 영상 제작 완료가 아니다.
- Supabase의 원본 자료는 스토리 66, 후보 115, 에피소드 6, 콘티 8개다. 운영 관리자 스키마와 로그인 역할은 아직 없다.
- 운영 DB 적용은 자동 승인 검토에서 거부되어 명시적인 승인을 기다리고 있다. `bootstrap.sql`은 기존 4개 앱 마이그레이션과 세 브랜드 설정을 담은 검토용 실행 계획이며 **아직 실행되지 않았다**. public 원본 테이블/Storage를 수정하거나 기존 역할의 비밀번호를 변경하지 않는다.

## 소유자가 필요한 설정 — 한 번에 진행

### 1. 운영 DB 변경 승인

작업 채팅의 `/workspace/outputs/production-recovery/bootstrap.sql`을 검토하고 적용 승인 여부를 알려 준다. 승인 후 작업자가 연결된 Supabase 도구로 적용·검증한다. 거부된 SQL을 다른 경로로 우회 실행하지 않는다. 사용자에게 DB 관리자 비밀번호나 NVIDIA 키를 채팅에 보내도록 요청하지 않는다.

적용 항목: 별도 비공개 `studio`/`studio_migrations` 스키마, 기존 앱 테이블/RLS, 최소 권한 `studio_app` 로그인, 기존 owner와 연결된 workspace, 발견.zip·다 잘하고 싶은데요·Dogfoot.zip 브랜드 설정. 게시/유료 실행은 계속 차단된다. 기본 편성값은 미확정 설정이며 실제 예약이나 성과가 아니다.

### 2. 기존 Worker와 GitHub 연결

Cloudflare 대시보드 → **Workers & Pages → ai-content-studio → Settings → Builds → Connect**.

| 항목 | 입력값 |
| --- | --- |
| Git 제공자 | GitHub |
| 저장소 | eye215/AI-Content-Studio |
| 운영 브랜치 | main |
| Root directory | 저장소 루트(`/`) |
| Build command | `npm run build:cloudflare` |
| Deploy command | `npm run deploy:cloudflare` |
| Worker 이름 | 기존 `ai-content-studio` 유지 |
| Node 버전 | 24 (`NODE_VERSION=24`, 빌드 환경 변수) |

이 설정 커밋이 main에 반영된 뒤 연결/배포한다. 자동 구성에서 R2 생성이나 유료 플랜 변경을 제안하면 적용하지 않는다. 기존 도메인/DNS는 변경하지 않는다. Git 연동으로 Cloudflare 자체 빌드가 배포하므로 API 토큰을 채팅으로 보낼 필요가 없다.

### 3. 운영 서버 Secrets

같은 Worker → **Settings → Variables and Secrets → Add → Type: Secret**. 아래 이름 각각에 비공개 `cloudflare-settings.txt`의 같은 이름 바로 아래 값을 복사한다. JSON 문자열의 따옴표/역슬래시를 잘못 복사하지 않도록 대시보드용 TXT도 함께 준비했다. 기존 값이 있으면 먼저 대조하며 임의로 삭제하지 않는다. **Save and deploy**로 저장한다.

| 이름 | 준비된 값의 위치 |
| --- | --- |
| `STUDIO_OWNER_JSON` | private JSON의 `STUDIO_OWNER_JSON` 값 전체 |
| `DATABASE_URL` | private JSON의 `DATABASE_URL` |
| `STUDIO_SESSION_SECRET` | private JSON의 같은 항목 |
| `STUDIO_ENCRYPTION_KEY` | private JSON의 같은 항목 |
| `INSTATOON_SUPABASE_BRIDGE_TOKEN` | private JSON의 같은 항목 |
| `INSTATOON_WORKSPACE_ID` | private JSON의 같은 항목 |

비공개 입력값: `/workspace/outputs/production-recovery/cloudflare-settings.txt`. CLI용 JSON: `/workspace/outputs/production-recovery/cloudflare-secrets.json`. 운영 DB 승인·적용 전에는 DB 연결이 정상화되지 않는다. 값을 GitHub, 게시물, 공개 저장소나 채팅 본문에 붙여넣지 않는다. 기존 NVIDIA Secret `NVIDIA_AI_API_KEY`는 **Supabase Edge Functions에 그대로 유지**하며 Worker로 복사하지 않는다. 비밀이 아닌 URL/런타임 값은 Wrangler 설정에 포함된다.

대안으로 작업자가 Cloudflare 배포 권한을 사용할 수 있게 연결되면, 준비된 파일을 `wrangler secret bulk`로 주입할 수 있다. 현재 이 실행환경의 `wrangler whoami`는 미인증이며 Cloudflare 연결 도구도 노출되어 있지 않다. 임시 계정·새 URL로 배포하지 않는다.

## 배포 뒤 작업자가 확인할 항목

1. 기존 URL `/api/version`의 실제 revision과 main을 비교한다.
2. `/api/health` 200과 실제 관리자 로그인·로그아웃을 확인한다.
3. 세 브랜드 설정과 다해 원본 자료 조회, 타 workspace 접근 차단을 확인한다.
4. 실제 NVIDIA 요청은 작업별 선택 모델만 사용하며 유료/다른 키 자동 대체 없이 검증한다.
5. Cloudflare 무료 플랜의 실제 CPU/요청 한도를 확인한다. 로컬 workerd 실행이나 번들 크기 검증만으로 무료 운영을 보장하지 않는다.
6. 실제 미디어 저장·FFmpeg 실행 경로와 다운로드를 기존 GitHub/Supabase 환경에서 연결한다. Worker의 로컬 파일과 자식 프로세스에 의존하지 않는다.
7. 발견.zip·다해·Dogfoot.zip 각각 실제 게시 가능한 MP4/게시글 1편을 생성·검수한다. 현재 이를 만족하는 산출물은 0편이다.
8. 소유자가 아이폰 Safari에서 로그인·브랜드 선택·영상 재생·다운로드를 확인한다. 아직 실기기 미검증이다.

공식 설정 근거: https://developers.cloudflare.com/workers/ci-cd/builds/ 및 https://developers.cloudflare.com/workers/configuration/secrets/ .
