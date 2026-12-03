# 로컬 개발과 복구

## 빠른 시작 — 외부 서비스와 Docker 없이

Node.js 22.13 이상, npm, Git이 필요하다. 검증 버전은 STATUS 참조.

```sh
npm ci
npm run setup
npm run db:migrate
npm run owner:init
npm run doctor
npm run dev
```

http://127.0.0.1:3000 의 운영 준비 상태 화면과 `/api/health`가 실행된다.
`/login` → `/studio`에서 채널 생성·수정·보관 및 정책 버전을 관리한다.
비공개 로그인 정보는 `.local/auth/operator-access.txt`에서 로컬로 확인하며, 초기화한 뒤에는 owner:init을 생략한다.
[인증·복구 범위](AUTHENTICATION.md) 참조. 영상 편집·실계정 게시·실측 대시보드는 아직 미완료다.
PGlite 데이터는 `.local/database`에 실제 저장된다. 앱과 migration 명령은 동시에 DB를 열지 말고
앱을 종료한 뒤 migration을 실행한다. production 다중 프로세스는 PostgreSQL을 사용한다.

`setup`은 `.env.local`이 없을 때만 랜덤 로컬 비밀값을 생성한다. 기존 설정을 덮어쓰거나 키를
출력하지 않는다. `.env.local`과 `.local`은 Git 제외. Windows에서는 파일의 상속 ACL도 확인하고
동기화/공유 폴더에 복사하지 않는다. 실제 SNS 토큰을 `.env.example`이나 GitHub Issue에 넣지 않는다.
비공개 media/evidence는 `private`/`artifacts`를 사용하고 `public`에 넣지 않는다.

현재 채널 fixture를 제품 데이터로 자동 주입하지 않는다. 테스트는 폐기되는 in-memory DB에만
두 콘셉트·두 workspace를 넣는다. 로컬 fixture가 정말 필요한 별도 DB에서만
`STUDIO_DISPOSABLE_DB=true`와 `npm run db:fixture`를 사용한다. fixture는 실계정/실적/인수 증거가 아니다.

## PostgreSQL로 전환

Docker가 있는 환경에서만 실행한다. 이 호스트에서는 Docker가 없어 아직 Compose 실기동은 미검증.

```sh
docker compose --env-file .env.local up -d db
```

`.env.local`의 `STUDIO_DATABASE=postgres`로 변경한 뒤:

```sh
npm run db:bootstrap
npm run dev
```

bootstrap은 migration owner로 스키마와 `studio_runtime`을 만들고, 랜덤 비밀번호를 가진
`studio_app` 최소 권한 로그인 역할을 **처음 한 번만** 만든다. 이미 존재하면 자동으로 비밀번호를
바꾸지 않고 실패한다. 반복 스키마 적용은 `npm run db:migrate`.
`DATABASE_ADMIN_URL`은 migration 프로세스 전용, `DATABASE_URL`은 소유자/superuser/BYPASSRLS가
아닌 `studio_app` 연결이다. Next에 admin URL을 런타임 DB로 넣으면 연결을 거부한다.
운영 배포에서는 migration 프로세스와 웹 프로세스의 환경 주입도 분리한다.

native PostgreSQL 테스트는 **폐기 가능한 `studio_test` DB만** 허용한다.
환경 변수 `STUDIO_TEST_DATABASE_URL`을 설정하면 `npm test`에 native 테스트가 추가된다.
CI는 매번 새 PostgreSQL 서비스와 임시 런타임 로그인을 만든다. 서비스가 없으면 해당 4개 테스트는
명시적으로 skip이며 PostgreSQL 실프로세스 검증을 통과했다고 기록하지 않는다.

## 검증

```sh
npm run check
npm run doctor
```

검사: Biome, TypeScript, 실제 PostgreSQL 엔진의 migration/RLS/복합 FK/권한 회귀,
비용·권리·승인 manifest 계약, 어댑터 차단, Next production build.
테스트는 유료 API나 SNS 게시를 호출하지 않는다. 렌더/실게시 회귀는 Phase 3/5에서 추가한다.

## migration와 복구

1. 운영 데이터가 생기면 migration 전에 앱/워커를 멈추고 DB 및 비공개 객체를 별도 백업한다.
2. native PostgreSQL은 `pg_dump`로 백업하고 별도 빈 DB에 `pg_restore`를 실행해 검증한다.
   PGlite는 프로세스를 멈춘 뒤 데이터 디렉터리 전체를 비공개 위치에 복사한다.
3. migration은 트랜잭션으로 적용되고 SHA-256 checksum을 저장한다. 적용된 SQL을 수정하지 않고
   새 번호 migration을 추가한다. PostgreSQL migration 실행은 advisory lock으로 직렬화한다.
4. 실패는 트랜잭션 rollback. 이미 적용된 운영 버전의 회귀는 forward fix 또는 검증된 백업 복구로 처리한다.
   금융·게시·감사·권리 증빙을 버리는 down migration을 운영에서 실행하지 않는다.
5. **폐기 가능한 빈 로컬 DB에 한해서** `STUDIO_DISPOSABLE_DB=true`와 `npm run db:rollback`.
   publication/audit/revenue/cost/media가 있으면 스크립트도 파괴적 rollback을 거부한다.
   down/up 재적용은 자동 회귀 테스트에 포함된다. 도메인 schema만 제거하며 공유 runtime 역할은 남긴다.

현재 CLI의 disposable 옵션은 운영 backup/restore 실행을 자동화하지 않는다. 실제 운영 복구 훈련은
배포 전 필요하다. `.local`과 원본 영상이 함께 든 백업을 공개 저장소에 올리지 않는다.
