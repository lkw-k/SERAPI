# SERAPI 기술 스펙

> 요구사항: [`docs/requirements-report.md`](docs/requirements-report.md) · 개발 순서: [`docs/plan.md`](docs/plan.md)
> 표기: **[가정]** 은 확정되지 않은 결정이다. 바뀌면 이 문서를 먼저 고치고 코드를 고친다.

## 1. 개요
- 학교 서버의 Gemma 4 26B 모델을 학교 구글 계정으로 발급한 API 키로 호출하게 하는 서비스
- 구성 요소 3개 + DB 1개

| 구성 요소 | 위치 | 역할 |
|---|---|---|
| 웹 (`web/`) | Vercel | 구글 로그인, 키 발급·목록·폐기, 사용법 문서, 사용량 (프론트 페이지 + 백엔드 API 라우트) |
| 게이트웨이 (`gateway/`) | 학교 서버 | 키 검증, 속도 제한, vLLM 중계, 사용량 기록 |
| vLLM | 학교 서버 | 모델 서빙 (OpenAI 호환) **[가정]** |
| Postgres | 클라우드 (Supabase 또는 Neon) | 사용자·키 해시·사용량. 웹과 게이트웨이가 공유 **[가정]** |

```
[사용자] ─구글 로그인→ [Vercel 웹] ──키 해시 저장──▶ [클라우드 Postgres]
                                                         ▲ 키 조회(캐시)·사용량 기록
[사용자 앱] ─Bearer 키→ [학교 서버 게이트웨이(GSMSV HTTPS 중계)] → [vLLM OpenAI 호환 서버]
```

- API 호출은 Vercel을 거치지 않는다 (서버리스 실행 시간 제한 → 스트리밍 중계에 불리)
- 웹과 게이트웨이는 서로 호출하지 않는다. DB만 공유 → 학교 서버에 관리용 API를 열지 않는다

## 2. 레포 구조
```
SERAPI/
├── web/                  # Next.js App Router + Auth.js (Vercel Root Directory = web)
│   ├── auth.ts           # Auth.js 설정 (Google provider, signIn 검증)
│   ├── lib/              # db.ts(postgres 클라이언트), keys.ts(키 생성·해시), session.ts
│   └── app/
│       ├── page.tsx              # /       소개 + 로그인
│       ├── keys/page.tsx         # /keys   키 관리
│       ├── docs/page.tsx         # /docs   사용법
│       ├── usage/page.tsx        # /usage  사용량
│       ├── denied/page.tsx       # /denied 로그인 거부 안내
│       └── api/
│           ├── auth/[...nextauth]/route.ts
│           ├── keys/route.ts         # GET, POST
│           ├── keys/[id]/route.ts    # DELETE
│           └── usage/route.ts        # GET
├── gateway/              # FastAPI + httpx + asyncpg (uv)
│   ├── app/
│   │   ├── main.py       # 앱, lifespan, 라우트
│   │   ├── config.py     # 환경변수
│   │   ├── auth.py       # 키 검증 + TTL 캐시
│   │   ├── limits.py     # 토큰 버킷, 동시성
│   │   ├── proxy.py      # vLLM 중계 (stream / non-stream)
│   │   ├── usage.py      # 사용량 배치 기록
│   │   └── errors.py     # OpenAI 스타일 에러
│   ├── tests/
│   ├── Dockerfile
│   └── pyproject.toml
├── db/migrations/        # 0001_init.sql ...
├── loadtest/chat.js      # k6 부하 테스트
├── docs/                 # requirements-report.md, plan.md, loadtest.md
├── spec.md
├── CLAUDE.md
└── README.md
```

## 3. 인증 (웹)
- Auth.js v5 (`next-auth@5`) Google provider, 세션 전략 JWT (DB 어댑터 미사용)
- authorization param: `hd=gsm.hs.kr`, `prompt=select_account`
  - `hd`는 구글 로그인 화면의 **힌트일 뿐** → 우회 가능하므로 서버에서 다시 검증한다
- `signIn` 콜백 서버 검증 — 아래 3개 모두 참이어야 통과
  1. `profile.hd === "gsm.hs.kr"`
  2. `profile.email_verified === true`
  3. `profile.email`이 `@gsm.hs.kr`로 끝남 (소문자 비교)
- 실패하면 `false` 대신 `"/denied"`를 반환해 안내 페이지로 보낸다
- 통과하면 `users` upsert (`email` 기준, `name`·`image`·`last_login_at` 갱신)
  - `is_blocked = true`이면 `"/denied?reason=blocked"` 반환
- 도메인은 `ALLOWED_DOMAIN` 환경변수 (기본 `gsm.hs.kr`)
- 세션이 필요한 페이지·API는 서버에서 `auth()`로 확인. API는 매 요청 `users`를 조회해 `is_blocked`도 확인

## 4. API 키
- 형식: `gsm-` + 랜덤 32바이트를 base62로 인코딩한 43자 (부족하면 앞을 `0`으로 채움) → 총 47자
  - 문자 집합: `0-9A-Za-z`, 생성은 CSPRNG (`crypto.getRandomValues`)
  - 예: `gsm-3xQ9...` (43자)
- DB 저장
  - `key_hash`: 전체 키 문자열(UTF-8)의 SHA-256 hex (64자)
  - `prefix`: 앞 8자 (예: `gsm-3xQ9`) — 화면 표시용
  - **원문은 저장하지 않는다.** 로그에도 남기지 않는다
- 원문은 `POST /api/keys` 응답에서 한 번만 반환 → 화면에서 "지금만 보인다" 안내 + 복사 버튼
- 폐기: soft delete (`revoked_at = now()`). 폐기된 키는 목록에서 빠지고 게이트웨이에서 403 `key_revoked`
- 1인당 활성 키(`revoked_at IS NULL`) 최대 `MAX_KEYS_PER_USER` (기본 3)

## 5. DB 스키마 (`db/migrations/0001_init.sql`)
```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text,
  image         text,
  is_admin      boolean NOT NULL DEFAULT false,
  is_blocked    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE api_keys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
  prefix       text NOT NULL,
  key_hash     text NOT NULL UNIQUE CHECK (char_length(key_hash) = 64),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
-- 내 활성 키 목록·개수
CREATE INDEX api_keys_user_active_idx ON api_keys (user_id) WHERE revoked_at IS NULL;

CREATE TABLE usage_logs (
  id                bigserial PRIMARY KEY,
  key_id            uuid NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ts                timestamptz NOT NULL DEFAULT now(),
  model             text,
  prompt_tokens     integer,
  completion_tokens integer,
  status            smallint NOT NULL,   -- HTTP 상태 코드 (클라이언트 중단은 499)
  latency_ms        integer NOT NULL
);
-- /api/usage (사용자별 기간 조회), 키별 조회
CREATE INDEX usage_logs_user_ts_idx ON usage_logs (user_id, ts DESC);
CREATE INDEX usage_logs_key_ts_idx  ON usage_logs (key_id, ts DESC);
```
- 게이트웨이의 키 조회 쿼리 (`key_hash` UNIQUE 인덱스 사용)
```sql
SELECT k.id, k.user_id, k.revoked_at, u.is_blocked
FROM api_keys k JOIN users u ON u.id = k.user_id
WHERE k.key_hash = $1;
```

## 6. 웹 API (모두 세션 필수)
- 공통
  - 세션 없음 → 401, 차단 사용자 → 403
  - 에러 본문: `{"error": "<한국어 메시지>"}`
  - DB는 `postgres` 드라이버로 직접 SQL (ORM 미사용)

| 메서드·경로 | 설명 | 성공 | 실패 |
|---|---|---|---|
| `GET /api/keys` | 내 활성 키 목록 | 200 | 401, 403 |
| `POST /api/keys` | 키 발급 | 201 | 400, 401, 403, 409 |
| `DELETE /api/keys/:id` | 내 키 폐기 | 204 | 401, 403, 404 |
| `GET /api/usage?days=7` | 내 사용량 | 200 | 400, 401, 403 |

- `GET /api/keys` → `[{ "id", "name", "prefix", "created_at", "last_used_at" }]` (`created_at` 내림차순)
- `POST /api/keys`
  - 요청: `{ "name": "내 과제용" }` — 앞뒤 공백 제거 후 1~50자, 아니면 400
  - 처리 (트랜잭션)
    1. `SELECT id FROM users WHERE id = $1 FOR UPDATE` — 같은 사용자의 동시 발급 직렬화
    2. 활성 키 수 ≥ `MAX_KEYS_PER_USER` → 409 `{"error": "키는 최대 N개까지 발급할 수 있습니다"}` (N = `MAX_KEYS_PER_USER`)
    3. 키 생성 → `prefix`, `key_hash`만 INSERT
  - 응답 201: `{ "id", "name", "prefix", "created_at", "key": "gsm-..." }` — **`key`는 이 응답에서만**
- `DELETE /api/keys/:id`
  - `UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`
  - 0행이면 404 (남의 키·없는 키·이미 폐기 모두 404 → 존재 여부 노출 방지)
  - `:id`가 uuid 형식이 아니면 404
- `GET /api/usage?days=7`
  - `days`: 1~30 정수, 기본 7, 범위 밖이면 400
  - 날짜 기준 `Asia/Seoul`, 오늘 포함 최근 `days`일
  - 응답
    ```json
    {
      "days": 7,
      "daily": [{ "date": "2026-12-01", "requests": 12, "prompt_tokens": 3400, "completion_tokens": 5100, "errors": 1 }],
      "by_key": [{ "key_id": "...", "name": "내 과제용", "prefix": "gsm-3xQ9", "requests": 12, "total_tokens": 8500 }]
    }
    ```
  - `errors` = `status >= 400`인 요청 수, `by_key`는 폐기된 키도 포함

## 7. 웹 페이지
| 경로 | 로그인 | 내용 |
|---|---|---|
| `/` | 불필요 | 서비스 소개, "학교 계정으로 로그인" 버튼 (로그인 상태면 `/keys`로 이동 링크) |
| `/keys` | 필요 | 키 목록(이름·접두사·생성일·마지막 사용), 발급 폼, 발급 직후 원문 1회 표시 + 복사, 폐기 버튼(확인 후) |
| `/docs` | 불필요 | `base_url`, 모델 이름, curl 예시, Python `openai` SDK 예시(stream 포함), 제한값, 에러 코드 표, "브라우저 프론트엔드에 키를 넣지 말 것" 안내 |
| `/usage` | 필요 | 최근 7일 일별 요청·토큰 표, 키별 합계 |
| `/denied` | 불필요 | 로그인 거부 안내 (`gsm.hs.kr` 계정만 가능 / 차단된 계정) |

- 로그인 필요 페이지에 세션이 없으면 `/`로 리디렉션
- 서버 컴포넌트 기본, 상호작용(발급·폐기·복사)만 클라이언트 컴포넌트
- `/docs` 예시 (값은 `NEXT_PUBLIC_GATEWAY_URL`, `NEXT_PUBLIC_MODEL_ID`에서)
  ```bash
  curl https://<GSMSV 도메인>/v1/chat/completions \
    -H "Authorization: Bearer $SERAPI_KEY" -H "Content-Type: application/json" \
    -d '{"model":"gemma-4-26b-a4b-it","messages":[{"role":"user","content":"안녕"}]}'
  ```
  ```python
  from openai import OpenAI
  client = OpenAI(base_url="https://<GSMSV 도메인>/v1", api_key=os.environ["SERAPI_KEY"])
  r = client.chat.completions.create(model="gemma-4-26b-a4b-it", messages=[{"role": "user", "content": "안녕"}])
  ```

## 8. 게이트웨이 (OpenAI 호환)
### 8.1 서빙 [가정]
- vLLM을 학교 서버 로컬에만 바인딩 (외부 노출 금지), 값은 plan 1단계 실측 후 확정
  ```bash
  vllm serve cyankiwi/gemma-4-26B-A4B-it-AWQ-4bit \
    --served-model-name gemma-4-26b-a4b-it \
    --host 127.0.0.1 --port 8001 \
    --max-model-len 8192 --max-num-seqs 32 --gpu-memory-utilization 0.90
  ```
- 모델 교체 = vLLM 실행 옵션 + 웹의 `NEXT_PUBLIC_MODEL_ID` 변경 (게이트웨이 코드 수정 없음)
  - 게이트웨이는 `model` 값을 그대로 전달하고 `/v1/models`도 vLLM 것을 그대로 전달한다
- 대안: LiteLLM Proxy (키 관리·제한 기능 내장). 이번에는 학습 목적상 직접 구현

### 8.2 엔드포인트
| 메서드·경로 | 인증 | 속도 제한 | 설명 |
|---|---|---|---|
| `GET /healthz` | 없음 | 없음 | `{"status":"ok","upstream":"ok"\|"down"}` (업스트림 확인 타임아웃 2초, 항상 200) |
| `GET /v1/models` | Bearer 키 | 없음 | vLLM `/v1/models` 응답 전달 |
| `POST /v1/chat/completions` | Bearer 키 | 적용 | stream / non-stream 중계 |

- 요청 본문이 JSON 객체가 아니면 400 `invalid_request_error`
- 업스트림의 4xx 응답(잘못된 모델명 등)은 상태 코드·본문을 그대로 전달
- CORS 헤더를 붙이지 않는다 → 브라우저에서 직접 호출 차단 (키 노출 방지)

### 8.3 키 검증
- `Authorization: Bearer <key>` → SHA-256 hex → 메모리 캐시 조회 → 없으면 DB 조회(§5 쿼리) → 캐시 저장
- 캐시: TTL `KEY_CACHE_TTL_S`(기본 60초), 최대 `KEY_CACHE_MAX`(기본 10000)개, 없는 키(조회 결과 없음)도 캐시 → 무작위 키 대입 시 DB 보호
- **폐기·차단 반영은 최대 TTL(60초)만큼 지연된다**
- 판정 순서
  1. 헤더 없음 / `Bearer ` 형식 아님 / DB에 없음 → 401 `invalid_api_key`
  2. `revoked_at` 있음 → 403 `key_revoked`
  3. `is_blocked` → 403 `user_blocked`

### 8.4 속도 제한 (단일 인스턴스 기준 인메모리)
- `POST /v1/chat/completions`에만 적용, 아래 순서로 검사
  1. **키별 동시성**: 진행 중 요청 수 ≥ `KEY_MAX_CONCURRENCY`(기본 2) → 429 `rate_limited` (`Retry-After: 1`)
  2. **키별 토큰 버킷**: 용량 `RATE_LIMIT_RPM`(기본 20), 초당 `RATE_LIMIT_RPM/60`개 보충, 요청당 1개 소비
     - 토큰 < 1 → 429 `rate_limited`, `Retry-After = ceil((1 - 토큰) / 초당보충)` 초
  3. **전체 동시성 세마포어**: `GLOBAL_MAX_CONCURRENCY`(기본 32), 최대 `GLOBAL_QUEUE_TIMEOUT_S`(기본 10초) 대기 → 초과 시 503 `over_capacity`
- 동시성 카운트와 세마포어는 응답(스트림 포함)이 끝나거나 클라이언트가 끊을 때 반환
- 한계: 게이트웨이를 여러 프로세스로 띄우면 제한이 프로세스별로 나뉜다 → uvicorn 워커 1개로 실행 (여러 개가 필요해지면 Redis로 이전)

### 8.5 중계
- httpx `AsyncClient` 하나를 lifespan에서 생성·재사용 (keep-alive), 타임아웃: 연결 5초 / 읽기 `UPSTREAM_TIMEOUT_S`(기본 300초)
- `UPSTREAM_API_KEY`가 있으면 vLLM에 `Authorization: Bearer` 로 전달 (사용자 키는 전달하지 않음)
- non-stream: 응답 JSON 전달, `usage`에서 토큰 수 수집
- stream (`"stream": true`)
  - 업스트림 요청에 `stream_options.include_usage = true`를 강제로 넣는다
  - SSE 줄(`data: ...`)을 받는 즉시 그대로 전달 (`Content-Type: text/event-stream`, `Cache-Control: no-cache`, `X-Accel-Buffering: no`)
  - `usage`가 있는 청크에서 토큰 수 수집
  - 클라이언트가 원래 `include_usage`를 요청하지 않았으면 usage 전용 청크(`choices`가 빈 배열)는 전달하지 않는다
  - 클라이언트가 끊으면 업스트림 스트림을 닫고 status 499로 기록
- 업스트림 연결 실패·타임아웃·5xx → 502 `upstream_unavailable` (스트림 시작 후 실패는 스트림 종료로 처리하고 502로 기록)

### 8.6 사용량 기록
- 요청이 끝나면 `asyncio.Queue`에 기록 → 백그라운드 작업이 `USAGE_FLUSH_INTERVAL_S`(기본 2초)마다 또는 `USAGE_BATCH_MAX`(기본 500)개가 차면 배치 저장
  - `usage_logs` 다중 INSERT (`executemany` / `copy_records_to_table`)
  - `api_keys.last_used_at = now()` 갱신 (배치 안 키 ID 집합에 대해 한 번)
- 기록 대상: 인증을 통과한 `POST /v1/chat/completions` 요청 (429·503 포함, 401은 키를 알 수 없으므로 제외)
- 앱 종료 시 큐에 남은 기록을 flush
- DB 저장 실패 시 로그만 남기고 버린다 (요청 처리에 영향 주지 않음)

### 8.7 에러 형식 (OpenAI 스타일)
```json
{ "error": { "message": "Invalid API key.", "type": "authentication_error", "code": "invalid_api_key" } }
```
| HTTP | `code` | `type` | 상황 |
|---|---|---|---|
| 400 | `invalid_request` | `invalid_request_error` | 본문이 JSON 객체가 아님 |
| 401 | `invalid_api_key` | `authentication_error` | 키 없음·형식 오류·없는 키 |
| 403 | `key_revoked` | `permission_error` | 폐기된 키 |
| 403 | `user_blocked` | `permission_error` | 차단된 사용자 |
| 429 | `rate_limited` | `rate_limit_error` | 분당 한도·키 동시성 초과 (+`Retry-After`) |
| 502 | `upstream_unavailable` | `server_error` | vLLM 연결 실패·타임아웃·5xx |
| 503 | `over_capacity` | `server_error` | 전체 동시성 대기 시간 초과 |

### 8.8 배포 크기·성능
- 런타임 의존성: `fastapi`, `httpx`, `asyncpg`, `uvicorn`, `uvloop`, `httptools` 만 (`uvicorn[standard]`의 watchfiles·websockets 등 제외)
- Docker: `python:3.12-slim` 멀티 스테이지 (빌드 단계에서 `uv sync --frozen --no-dev`, 실행 단계에는 `.venv`와 `app/`만 복사), 목표 150MB 이하
- 실행: `uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1 --loop uvloop --http httptools`
  - 비동기 I/O라 워커 1개로 동시 스트림 수십 개 처리 (병목은 GPU)
- DB: asyncpg 풀 (min 1, max 5). 풀러(PgBouncer 트랜잭션 모드) URL이면 `statement_cache_size=0`

## 9. 보안
- 키는 SHA-256 해시만 저장, 원문은 발급 응답 1회만. 로그·에러 메시지에 키를 넣지 않는다
- 도메인 검증은 반드시 서버(`signIn` 콜백)에서
- HTTPS 필수: 웹은 Vercel, 게이트웨이는 GSMSV HTTPS 중계. 평문 HTTP로 외부 노출 금지, vLLM(8001)은 로컬 전용
- 게이트웨이는 CORS를 허용하지 않는다. `/docs`에 "키는 서버·스크립트에서만 사용, 브라우저 프론트엔드에 넣지 말 것" 안내
- `.env` 커밋 금지 (`.gitignore`), `.env.example`만 커밋

### 9.1 환경변수
| 이름 | 사용처 | 기본값 | 설명 |
|---|---|---|---|
| `DATABASE_URL` | web, gateway | — | Postgres 접속 URL (풀러 URL 권장) |
| `AUTH_SECRET` | web | — | Auth.js 세션 암호화 키 (`npx auth secret`) |
| `AUTH_GOOGLE_ID` | web | — | 구글 OAuth 클라이언트 ID |
| `AUTH_GOOGLE_SECRET` | web | — | 구글 OAuth 클라이언트 시크릿 |
| `ALLOWED_DOMAIN` | web | `gsm.hs.kr` | 로그인 허용 도메인 |
| `MAX_KEYS_PER_USER` | web | `3` | 1인당 활성 키 수 |
| `NEXT_PUBLIC_GATEWAY_URL` | web | — | `/docs`에 표시할 base_url (예: `https://<GSMSV 도메인>/v1`) |
| `NEXT_PUBLIC_MODEL_ID` | web | `gemma-4-26b-a4b-it` | `/docs`에 표시할 모델 이름 |
| `UPSTREAM_BASE_URL` | gateway | `http://127.0.0.1:8001/v1` | vLLM 주소 |
| `UPSTREAM_API_KEY` | gateway | (없음) | vLLM `--api-key`를 쓸 때 |
| `UPSTREAM_TIMEOUT_S` | gateway | `300` | 업스트림 읽기 타임아웃 |
| `KEY_CACHE_TTL_S` | gateway | `60` | 키 캐시 TTL |
| `KEY_CACHE_MAX` | gateway | `10000` | 키 캐시 최대 항목 |
| `RATE_LIMIT_RPM` | gateway | `20` | 키당 분당 요청 |
| `KEY_MAX_CONCURRENCY` | gateway | `2` | 키당 동시 요청 |
| `GLOBAL_MAX_CONCURRENCY` | gateway | `32` | 전체 동시 요청 상한 |
| `GLOBAL_QUEUE_TIMEOUT_S` | gateway | `10` | 전체 상한 대기 시간 |
| `USAGE_FLUSH_INTERVAL_S` | gateway | `2` | 사용량 배치 저장 주기 |
| `USAGE_BATCH_MAX` | gateway | `500` | 사용량 배치 최대 크기 |

## 10. 비기능 요구사항
- 안정성 목표: **동시 50명이 5분 이상 계속 요청해도 안정적**
  - 5xx 비율 1% 미만, 게이트웨이 메모리 증가 없음 (누수 없음)
- 부하 테스트: k6 (`loadtest/chat.js`) — locust는 대안
  - 시나리오: 50 VU, 5분 유지 (`stages`: 30초 램프업 → 5분 유지 → 30초 램프다운), VU마다 stream 요청 반복
  - 테스트 키는 `RATE_LIMIT_RPM`·`KEY_MAX_CONCURRENCY`를 올린 게이트웨이 설정으로 실행 (제한이 아니라 용량을 측정)
  - 측정: 성공률, p50/p95 전체 지연, p95 첫 토큰 지연(TTFT), 초당 생성 토큰 수
  - 실행: `k6 run -e BASE_URL=https://<GSMSV 도메인>/v1 -e API_KEY=gsm-... loadtest/chat.js`
  - 결과와 조정값은 `docs/loadtest.md`에 기록
- 배포 크기: 게이트웨이 이미지 150MB 이하, 웹 의존성은 `next`·`react`·`react-dom`·`next-auth`·`postgres`만

## 11. 배포
- 웹 (Vercel)
  - Root Directory = `web`, 환경변수 §9.1 등록
  - 구글 OAuth 승인된 리디렉션 URI: `https://<웹 도메인>/api/auth/callback/google`
  - DB 클라이언트는 서버리스 환경을 고려해 풀러 URL + `prepare: false`
  - `next.config`에 `output: "standalone"` → 필요하면 학교 서버에서도 `node server.js`로 실행 가능 (이 경우 `AUTH_URL` 또는 `AUTH_TRUST_HOST=true` 추가)
- 게이트웨이 (학교 서버)
  - `docker build -t serapi-gateway gateway/` → `docker run --env-file gateway/.env -p 127.0.0.1:8000:8000 serapi-gateway`
  - 또는 `uv sync --no-dev` + systemd
  - GSMSV가 `https://<GSMSV 도메인>` → `127.0.0.1:8000` 중계, SSE 응답 버퍼링 끄기
- DB: `db/migrations/*.sql`을 번호 순서대로 적용 (`psql "$DATABASE_URL" -f db/migrations/0001_init.sql`)
