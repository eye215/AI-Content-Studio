# ADR 0001 — 로컬 우선 기반과 외부 제공자 실행 조건

상태: Phase 0 결정. 확인일 2026-12-03. 운영 권한이나 라이선스 승인을 대신하지 않는다.

## 저장소 조사 / P0-01

착수 기준 main `ba01fc8`. README와 docs의 PRODUCT_SPEC, ARCHITECTURE, INTEGRATIONS,
IMPLEMENTATION_PLAN, TEST_PLAN 5개를 모두 읽었다. 실행 코드, package manifest,
기존 FFmpeg 엔진, media 파일, AGENTS.md는 저장소에 없었다. 전달된 workspace에도
별도 엔진이 없었다. 다른 개인 폴더를 탐색하거나 다른 프로젝트의 권리를 추정하지 않았다.
재사용할 엔진은 현재 없음. 추후 제공되면 출처/라이선스/입출력/회귀를 검증하고 어댑터로 연결한다.

## 기술 선택 / P0-02

- Next.js App Router + React + TypeScript. 서버 API와 관리자 웹을 하나의 코드베이스에서 시작한다.
  설치 시 npm registry와 [공식 설치 문서](https://nextjs.org/docs/app/getting-started/installation)를
  확인했고 package-lock으로 고정한다. 현재 Node 26에서 로컬 검증, CI는 Node 24.
- PostgreSQL 17을 운영 기준으로 한다. 외부 Supabase 프로젝트 생성이나 유료 서비스를 사용하지 않는다.
  로컬 개발은 서버 내 PGlite의 실제 PostgreSQL 엔진으로 Docker 없이 실행할 수 있다.
  [PGlite](https://pglite.dev/docs/)는 단일 연결이므로 운영 DB/분산 워커 검증을 대신하지 않는다.
  PostgreSQL 프로세스 통합 테스트는 CI의 폐기 가능한 서비스에서 별도로 실행한다.
- 23개 도메인 테이블, tenant 복합 FK, FORCE RLS, 최소 권한 NOLOGIN 역할.
  [PostgreSQL RLS](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)에 따라
  superuser/owner/BYPASSRLS 연결을 일반 API 런타임으로 허용하지 않는다.
  서버가 검증한 actor/workspace를 트랜잭션 로컬 컨텍스트로 설정한다.
  사용자 세션·CSRF는 Phase 1 선행 작업이며 현재 공개 데이터 API는 없다.
- 로컬 파일 저장은 비공개 `.local`/`private` 경로만 사용한다. S3 호환 인터페이스는 추후 Phase 2에 추가한다.
  public 버킷/실제 영상/권리 증빙은 이 PR에 없다.
- AI 어댑터 계약: capability, healthcheck, estimate, license, run, usage, provenance, cancel.
  NVIDIA·오픈 모델을 특정 서비스에 묶지 않는다. 실행 전 설정/라이선스/알려진 0원 비용을 검사한다.
  fixture는 테스트 프로세스 전용이고 production 지원 상태에 반영하지 않는다.

## 영상 엔진과 라이선스

- [Remotion 공식 가격](https://www.remotion.dev/docs/license/pricing): 개인/3인 이하 회사의 무료 조건이 안내돼 있다.
  실제 운영 조직의 적격성은 아직 미확인이다. 라이선스를 확인한 뒤에만 렌더를 활성화한다.
  SaaS 확장 시 기존 무료 조건이 유지된다고 가정하지 않는다. 이 Phase에는 패키지/템플릿 렌더가 없다.
- [FFmpeg 법적 안내](https://ffmpeg.org/legal.html): 빌드 옵션/라이브러리에 따라 LGPL/GPL 조건이 달라진다.
  Phase 3에서 실제 바이너리의 버전·빌드 설정·소스 출처를 기록하고 subprocess(shell:false)로 실행한다.
  현재 호스트 PATH에 ffmpeg/ffprobe가 없으며 기존 영상 엔진도 없어 실렌더를 완료했다고 표시하지 않는다.
- NVIDIA [일반 FAQ](https://docs.api.nvidia.com/nim/docs/product)와
  [라이선스 개요](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-software-licensing-overview-and-faq/)
  확인. 개발/테스트 접근과 프로덕션 허용을 구별해야 한다. 각 모델 및 배포 방식 조건은 별개다.
  원격 NIM 호출/모델 다운로드/서브스크립션/무료 크레딧 소비를 하지 않았다.
  라이선스/예산/장비가 확인된 로컬 오픈 모델을 우선 연결한다.

## YouTube 공식 API

- [videos.insert](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert): OAuth
  `youtube.upload`, 계정 확인/조회는 필요한 최소 readonly scope, Analytics는
  `yt-analytics.readonly`를 단계적으로 요청한다. 금전 통계는 별도 자격 및 monetary scope가 필요하다.
- [quota](https://developers.google.com/youtube/data/determine_quota_cost) 확인 당시 문서는
  search 100회/일, upload 100회/일, 기타 10,000 units/일의 기본 할당을 안내한다.
  실제 프로젝트 Console의 할당을 활성화 전에 재검증한다. 통화 비용과 API quota를 구별한다.
- [현재 감사 안내](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)는
  미검증 프로젝트의 강제 private 제한이 해제됐다고 설명한다. 과거의 private-only 조건을
  구현에 고정하지 않는다. 안전 기본값으로 매 요청에 privacyStatus=private를 명시하고,
  공개 여부/계정/영상/문구는 사람의 승인을 받는다. API 기본 공개값에 의존하지 않는다.
- OAuth 프로젝트/대상 identity/실제 quota/업로드/조회수 수집은 아직 미검증.
  Phase 5 제공자 ADR에는 실제 응답을 비밀 제거한 계약 fixture와 실패 사례를 추가해야 한다.

## Instagram 공식 API

- [Instagram Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login):
  professional 계정 필요, Facebook Page 연결 없이 Instagram 자체 로그인 경로를 사용한다.
  기본/게시 scope는 `instagram_business_basic`, `instagram_business_content_publish`.
  지표 권한은 활성화 시 현재 Insights 문서를 별도 확인한다. 구형 scope를 사용하지 않는다.
- [Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login):
  소유·관리하고 대시보드에 추가한 계정은 Standard Access, 타인 계정은 Advanced Access 조건 확인.
  서버 코드 교환과 장기 토큰 갱신, exact redirect URI, state 검증을 사용한다.
  토큰은 서버의 암호화 저장소/credential reference에만 둔다.
- [게시 문서](https://developers.facebook.com/documentation/instagram-platform/content-publishing):
  컨테이너 생성→상태 확인→게시→remote ID 확인. 현재 계정의 게시 한도 API를 확인하며
  정적 숫자로 무제한 무료 게시를 보장하지 않는다. 공식 host에 Facebook이라는 이름이
  포함된 것과 Facebook 게시 기능은 별개지만 이 MVP의 대상 provider는 YouTube/Instagram만 허용한다.
- Meta 관리자 로그인·대상 계정 권한·토큰·실제 게시/insights는 아직 미검증.
  기획서/fixture 통과를 계정 연결 성공으로 표시하지 않는다. 기존 계정을 삭제하거나 바꾸지 않는다.

## 비용과 배포 / P0-05

외부 서비스 월 예산 0원, 유료 실행 불가, 게시 OFF. 가격 미확인(null)도 실행 차단.
로컬 컴퓨터의 기존 전기/디스크/네트워크까지 무상이라는 뜻은 아니다. 외부 호스팅,
GPU, 객체 저장소, 모델 라이선스에 지출을 확정하지 않는다.
GitHub public 저장소의 기본 hosted CI만 사용하며 유료 runner/마켓 액션/배포 서비스는 없다.
[GitHub Actions 비용 공식 문서](https://docs.github.com/en/billing/concepts/product-billing/github-actions)를
2026-12-04 KST 재확인: public 저장소의 standard runner는 무료다. larger runner를 사용하지 않으며
아티팩트 업로드는 없다. npm 캐시는 기본 무료 10 GB 한도 내에서만 쓰고 한도/결제 설정을 바꾸지 않는다.
로컬 Next 프로세스는 127.0.0.1로 바인딩한다. PostgreSQL 전환 절차와 복구는 LOCAL_DEVELOPMENT 참고.
공개 서비스 배포는 Phase 1 인증, 권한, 보안 및 비용 검증을 통과한 뒤 별도 결정한다.

## 한계

현재 코드는 Phase 0 기반이다. 원자적 예산 예약/outbox/실행 직전 승인 재검사/암호화 토큰 저장소/
실제 렌더/공식 API 어댑터는 각 후속 Issue에서 구현한다. 순수 gate 함수가 데이터베이스의
원자적 검사나 플랫폼의 실계정 검증을 대신하지 않는다.
