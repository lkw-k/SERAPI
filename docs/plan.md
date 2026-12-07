# 단계별 개발 계획서 — SERAPI

> 요구사항은 [`requirements-report.md`](requirements-report.md), 구현 기준은 [`spec.md`](../spec.md).
> 규칙: 이전 단계의 완료 기준을 모두 체크해야 다음 단계로 넘어간다.

## 진행 현황
| 단계 | 내용 | 담당 | 상태 |
|---|---|---|---|
| 0 | 레포 전환 + 문서 | Claude | 완료 |
| 1 | 서빙 확인 (vLLM) | 사용자 | 대기 |
| 2 | DB 스키마 + 게이트웨이 | Claude | 완료 (임시 Postgres + 가짜 업스트림으로 실측, 1단계 후 실제 vLLM으로 재확인) |
| 3 | 웹: 로그인 + 키 관리 | Claude | 완료 (임시 Postgres로 API 실측, 실제 구글 로그인은 4단계에서 확인) |
| 4 | 연결: 배포 + 처음부터 끝까지 테스트 | 사용자 + Claude | 대기 |
| 5 | 제한·사용량 | Claude | 대기 |
| 6 | 부하 테스트 | 사용자 + Claude | 대기 |
| 7 | (선택) 관리자 | Claude | 대기 |

---

## 0단계 — 레포 전환 + 문서
- 작업
  - 돌다리 프로젝트 파일 삭제, `.gitignore`를 Node + Python용으로 새로 작성
  - `docs/requirements-report.md`, `docs/plan.md`, `spec.md`, `README.md`, `CLAUDE.md` 작성
  - 프로젝트 세팅: `web/`(Next.js standalone), `gateway/`(uv + FastAPI `/healthz`), 루트 `docker-compose.yml`·`.env.example`
- 완료 기준
  - [x] main에 돌다리 파일이 남아 있지 않다
  - [x] 문서 5개가 용어·숫자·엔드포인트 기준으로 서로 맞는다 (교차 검증)
  - [x] `web`: `npm run lint`, `npm run build` 통과 (standalone 36MB)
  - [x] `gateway`: `uv run pytest`, `uv run ruff check .` 통과
  - [x] `.env.example`의 환경변수 이름이 spec §9.1 표와 일치
- 학습 포인트
  - 요구사항(무엇을) → 스펙(어떻게) → 계획(어떤 순서로)을 분리하는 이유
  - "확정"과 "가정"을 구분해 적으면 나중에 바꿀 지점이 보인다

## 1단계 — 서빙 확인 (사용자 진행)
- 작업
  - 학교 서버에 vLLM 실행 (spec §8.1 명령 참고), `127.0.0.1:8001`에만 바인딩
  - `curl`로 `/v1/models`, `/v1/chat/completions` (stream / non-stream) 응답 확인
- 완료 기준
  - [ ] `/v1/models`에 `gemma-4-26b-a4b-it`가 보인다
  - [ ] non-stream 응답에 `usage`가 있다
  - [ ] `stream_options.include_usage=true` 스트림의 마지막 청크에 `usage`가 있다
  - [ ] GPU 메모리 기준 `--max-num-seqs`, `--max-model-len` 값을 기록했다
- 학습 포인트
  - OpenAI 호환 API의 요청·응답 구조 (`messages`, `choices`, `usage`)
  - SSE 형식: `data: {...}\n\n` 줄 단위, 끝은 `data: [DONE]`
  - vLLM의 continuous batching → 동시 요청 수(`max-num-seqs`)와 처리량의 관계
  - AWQ 4bit 양자화가 메모리·속도에 주는 영향

## 2단계 — DB 스키마 + 게이트웨이
- 작업
  - `db/migrations/0001_init.sql` 작성, 로컬 Postgres(compose `db`)에 적용
  - `gateway/` FastAPI 프로젝트: 설정, `/healthz`, 키 검증(해시 조회 + TTL 캐시), `/v1/models`, `/v1/chat/completions` 중계, OpenAI 스타일 에러
  - DB에 직접 넣은 테스트 키로 로컬 검증 (vLLM 대신 테스트용 가짜 업스트림 사용 가능)
- 완료 기준
  - [x] 마이그레이션이 빈 DB에 오류 없이 적용된다
  - [x] 키 없음·틀린 키 → 401 `invalid_api_key`, 폐기 키 → 403 `key_revoked`, 차단 사용자 → 403 `user_blocked`
  - [x] non-stream / stream 모두 OpenAI Python SDK로 호출된다
  - [x] 클라이언트가 `include_usage`를 요청하지 않으면 usage 청크가 전달되지 않는다
  - [x] 업스트림 다운 시 502 `upstream_unavailable`
  - [x] `uv run pytest`, `uv run ruff check .` 통과
- 학습 포인트
  - 키를 해시로 저장하는 이유 (DB 유출 시 원문 노출 방지) / 비밀번호와 달리 bcrypt가 아니라 SHA-256인 이유 (키는 엔트로피가 충분하고, 매 요청 검증이 빨라야 함)
  - TTL 캐시의 트레이드오프: DB 부하 ↓ vs 폐기 반영 지연(최대 60초)
  - `httpx.AsyncClient` 스트리밍과 FastAPI `StreamingResponse`로 바이트를 그대로 흘려보내는 법
  - 커넥션 풀(httpx, asyncpg)을 앱 수명 주기(lifespan)에서 한 번만 만드는 이유

## 3단계 — 웹: 로그인 + 키 관리
- 작업
  - `web/` Next.js(App Router) + Auth.js Google provider → 2026-12-08 GitHub provider로 변경 (학교 이메일 인증 확인)
  - signIn 콜백 서버 검증 (`hd`, `email_verified`, 이메일 도메인), `users` upsert
  - `/api/keys` GET·POST·DELETE, `/keys` 페이지 (발급 직후 원문 1회 표시)
  - `/docs` 사용법 페이지 (spec §7, 4단계 확인의 전제) — 리뷰 후 추가
- 완료 기준
  - [x] `gsm.hs.kr` 외 계정은 로그인 거부 + 안내 페이지로 이동
  - [x] 발급 응답에서만 원문 키가 나오고, DB에는 해시·접두사만 있다
  - [x] 활성 키 3개에서 추가 발급 시 409
  - [x] 남의 키 삭제 시 404, 폐기 후 목록에서 사라진다
  - [x] `npm run build`, `npm run lint` 통과
- 학습 포인트
  - OAuth 흐름 (authorization code), `hd` 파라미터는 화면 힌트일 뿐 → 서버 검증이 필수인 이유
  - JWT 세션 vs DB 세션
  - 동시 발급 경쟁 조건과 트랜잭션(`SELECT ... FOR UPDATE`)으로 막는 법
  - 소유권 확인 실패를 403이 아니라 404로 응답하는 이유 (존재 여부 노출 방지)

## 4단계 — 연결: 배포 + 처음부터 끝까지 테스트
- 작업
  - 학교 서버에서 `docker compose up -d --build` (web·gateway·db), 환경변수 등록
  - 구글 OAuth 리디렉션 URI 등록, GSMSV HTTPS 중계 연결 (web 3000, gateway 8000)
  - `/docs` 페이지에 실제 `base_url` 반영
- 완료 기준
  - [ ] 학교 계정 로그인 → 키 발급 → `/docs`의 curl·Python 예시가 그대로 동작
  - [ ] 웹에서 키 폐기 후 60초 안에 게이트웨이가 403 반환
  - [ ] 게이트웨이는 HTTPS로만 외부에 노출되고, vLLM 포트는 외부에서 닫혀 있다
  - [ ] 이미지 크기 기록 (목표: gateway 150MB, web 200MB 이하)
- 학습 포인트
  - 웹과 게이트웨이를 왜 나눴는가 (스트리밍·속도 제한은 비동기 상주 프로세스, 재배포 영향 분리)
  - Next.js `standalone` 출력과 멀티 스테이지 빌드로 이미지 크기를 줄이는 원리
  - 리버스 프록시(HTTPS 종료)와 SSE 버퍼링 끄기
  - 환경변수로 환경(로컬·배포)을 나누는 법

## 5단계 — 제한·사용량
- 작업
  - 게이트웨이: 키별 토큰 버킷, 키별 동시성, 전체 동시성 세마포어
  - 게이트웨이: `usage_logs` 비동기 배치 기록, `last_used_at` 갱신
  - 웹: `GET /api/usage`, `/usage` 페이지
- 완료 기준
  - [x] 분당 21번째 요청 → 429 `rate_limited` + `Retry-After`
  - [x] 같은 키로 3번째 동시 요청 → 429 `rate_limited`
  - [x] 전체 상한 초과 후 대기 10초 초과 → 503 `over_capacity`
  - [x] 스트림·논스트림 모두 토큰 수가 `usage_logs`에 기록된다
  - [ ] `/usage`에서 최근 7일 일별 요청·토큰이 보인다
- 학습 포인트
  - 토큰 버킷 알고리즘 (용량, 보충 속도, `Retry-After` 계산)
  - 세마포어로 동시성 제한 / 대기열 타임아웃
  - 요청마다 INSERT 하지 않고 배치로 모으는 이유와 종료 시 남은 로그 flush
  - 인메모리 제한의 한계 (단일 인스턴스 기준, 여러 개면 Redis 필요)

## 6단계 — 부하 테스트
- 작업
  - `loadtest/chat.js` (k6)로 동시 50명 × 5분 실행, 결과를 `docs/loadtest.md`에 기록
  - 결과를 보고 `GLOBAL_MAX_CONCURRENCY`, vLLM `--max-num-seqs` 조정
- 완료 기준
  - [ ] 50 VU × 5분 동안 5xx 비율 1% 미만
  - [ ] p95 첫 토큰 지연(TTFT)·전체 지연·초당 토큰 수 기록
  - [ ] 조정 전후 값과 근거를 기록했다
- 학습 포인트
  - VU(가상 사용자)와 RPS의 차이, 제한값이 결과에 미치는 영향 (테스트용 키는 제한을 풀어둔다)
  - 병목 찾기: GPU(vLLM) / 게이트웨이 CPU / DB 중 어디가 먼저 막히는가
  - TTFT와 처리량의 트레이드오프

## 7단계 — (선택) 관리자
- 작업
  - [x] `/admin` 사용량 대시보드 — 사용자 결정으로 `ADMIN_PASSWORD` 비밀번호 방식 (spec §7)
  - 남음: 키 강제 폐기, 사용자 차단·해제
- 완료 기준
  - [ ] 관리자가 아닌 사용자는 `/admin`, `/api/admin/*`에 403
  - [ ] 차단 사용자는 로그인 거부 + 게이트웨이 403 `user_blocked` (최대 60초 지연)
- 학습 포인트
  - 권한(인가) 검사를 화면이 아니라 API에서 해야 하는 이유
  - 감사 로그가 왜 필요한가 (이번 범위에서는 생략, 이유 기록)
