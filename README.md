# AI Content Studio

여러 채널의 소재·권리·실제 영상 제작·승인·공식 API 게시·실측 성과를 관리하는 플랫폼.

**현재: Phase 0 기반 구현 중. MVP 미완료.** 실제 계정 연결, MP4 제작, SNS 게시, 성과 수집은
아직 구현·검증되지 않았습니다. 상태 화면이나 fixture를 실제 게시/매출로 표시하지 않습니다.

## 실행

Node.js 22.13+에서:

```sh
npm ci
npm run setup
npm run db:migrate
npm run dev
```

http://127.0.0.1:3000 — Docker/클라우드 없이 로컬 PostgreSQL 엔진(PGlite)으로 시작합니다.
운영 PostgreSQL 구성과 안전한 migration 복구는 [로컬 개발 가이드](docs/LOCAL_DEVELOPMENT.md)를 보세요.

## 개발

```sh
npm run check
npm run doctor
```

- [진행 상황·검증·차단 사항](docs/STATUS.md)
- [Phase 0–6의 46개 Issue와 의존성/병렬 작업](docs/ROADMAP.md)
- [기술·무료 조건·공식 API 검증 ADR](docs/adr/0001-stack-and-provider-feasibility.md)
- [제품 기획](docs/PRODUCT_SPEC.md) · [구조](docs/ARCHITECTURE.md) · [연동](docs/INTEGRATIONS.md)
- [구현 계획](docs/IMPLEMENTATION_PLAN.md) · [인수 테스트](docs/TEST_PLAN.md)

기본 월 외부 서비스 예산 0원·유료 호출 비활성·SNS 게시 OFF. Facebook 자동 게시 제외.
키/개인정보/실제 영상/권리 증빙은 Git 제외. 명시 승인된 렌더·문구·계정만 게시하도록 개발합니다.
최종 인수는 두 콘셉트의 권리 확인 실제 영상 MP4, 최소 1개 실계정 게시 URL, 실제 조회수입니다.
