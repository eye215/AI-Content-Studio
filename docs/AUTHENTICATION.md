# 로컬 관리자 인증

Phase 1은 직접 운영하는 **단일 관리자 / 단일 Node 프로세스**를 지원한다.
SNS OAuth와 관리자 인증은 별개다. 외부 인증 서비스나 유료 API를 사용하지 않는다.
여러 운영자 초대·SSO·MFA·다중 인스턴스 인증은 이 변경의 완료 범위가 아니다.

## 초기 설정

1. `npm run setup`으로 비공개 환경 파일을 준비한다.
2. 로컬 서버를 종료한 상태에서 `npm run owner:init`을 실행한다.
   PostgreSQL은 CLI 전용 `DATABASE_ADMIN_URL`이 필요하며 runtime 로그인에 소유권을 주지 않는다.
3. `.local/auth/operator-access.txt`를 로컬에서 열어 로그인한다.
   비밀번호를 채팅·화면 캡처·Issue·로그에 복사하지 않는다.
4. `npm run dev` 또는 build 후 `npm start`로 실행하고 `/login`에 접속한다.

init은 실제 workspace와 admin membership을 생성한다. 기존 관리자/비밀번호는 덮어쓰지 않는다.
파일 경로는 서버 전용 `STUDIO_AUTH_DIR`로 바꿀 수 있다. 공개/static 디렉터리를 지정하면 안 된다.
기본 auth 디렉터리는 Windows에서 현재 사용자와 SYSTEM만 상속하도록 ACL을 설정하며,
Unix는 디렉터리 0700 / 파일 0600을 사용한다. ACL 설정 실패 시 자격 증명을 만들지 않는다.
`operator-access.txt`는 자동 생성한 비밀번호의 **평문 로컬 보관 파일**이다.
첫 로그인 후 개인 비밀번호 관리자에 보관하고 파일을 제거할 수 있다. 서버는 이 파일을 읽지 않는다.
서버는 `owner.json`의 random salt + scrypt hash만 읽는다. 두 파일 모두 Git에서 제외한다.

`STUDIO_ORIGIN`은 브라우저가 접속하는 정확한 origin이어야 한다(예: `http://127.0.0.1:3000`).
다른 hostname/port는 허용하지 않는다. HTTP는 loopback만 허용하고 그 외에는 HTTPS가 필요하다.
이 버전을 인터넷 다중 사용자 서비스로 배포한 것으로 간주하지 않는다.

## 세션과 권한

- 무작위 nonce와 세션 ID, workspace/user ID, credential revision, 8시간 만료를 HMAC-SHA256으로 서명한다.
- cookie는 HttpOnly / SameSite=Strict / Path=/이며 HTTPS 설정에서는 Secure도 적용한다.
- DB에는 bearer cookie 대신 SHA256 hash를 저장한다. 매 보호 요청마다 DB 만료·폐기와 현재 membership/role을 재확인한다.
- 데이터 접근과 세션 확인은 같은 workspace transaction에서 실행한다. workspace/user ID를 JSON·query·forwarded header에서 받지 않는다.
- 모든 변경 요청은 정확한 Origin을 요구한다. 공개 signup, 쿠키 내용을 반환하는 API, Facebook 게시 API는 없다.
- JSON 요청은 stream 크기까지 제한하며 클라이언트에는 정해진 오류 코드와 request ID만 보낸다.
- 로그아웃은 DB에서 해당 세션을 폐기한다. 복사한 이전 쿠키도 다시 사용할 수 없다.
- 로그인은 단일 프로세스에서 15분당 8회로 제한한다. 서버 재시작 시 제한은 초기화되며,
  여러 프로세스/공개 배포를 지원하려면 공유 rate limiter와 인증 체계를 먼저 확장해야 한다.

`npm run owner:rotate`는 새 비밀번호와 credential revision을 생성한다.
이전 모든 쿠키가 무효화되며 workspace·채널·금융/게시 기록은 유지한다.
비밀번호를 분실했을 때도 이 명령을 사용한다. 키 파일이나 실제 DB를 삭제해 복구하지 않는다.
환경의 `STUDIO_SESSION_SECRET` 변경도 기존 서명을 무효화한다.

## DB / 검증

002 migration은 auth_sessions와 본인 세션 RLS를 추가한다. runtime에는 SELECT/INSERT와
revoked_at UPDATE만 허용한다. 001 checksum은 보존한다. 세션이 있는 DB의 disposable rollback도 거부한다.
PGlite 연결은 API/Server Component bundle 사이에서 프로세스 전역으로 공유한다.
여러 프로세스나 여러 서버는 PostgreSQL이 필요하다.

자동 검증: hash/오류/위조·만료·교차 workspace/role 변경/폐기/credential rotation/Origin/크기 제한,
실제 production HTTP 로그인→보호 화면→로그아웃→cookie replay 차단。
native PostgreSQL CI에서는 non-owner runtime으로 세션을 생성하고 폐기한다.
향후 워커·파일 저장소도 각 도입 시 같은 workspace 격리 검증을 추가해야 한다.
