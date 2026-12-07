# SERAPI — 학교 LLM API 키 발급 서비스

GitHub 로그인(학교 이메일 인증 계정)으로 API 키를 발급받아 학교 서버의 Gemma 4 26B를 OpenAI 호환 API로 호출하는 서비스. 목적은 **구현 방식 학습**.

- 무엇을: `docs/requirements-report.md` / 어떻게: `spec.md` (구현의 기준) / 어떤 순서로: `docs/plan.md`
- 스펙과 코드가 다르면 스펙이 기준이다. 스펙을 바꿔야 하면 **스펙을 먼저 고치고** 같은 커밋 또는 직전 커밋에 반영한다

## 구조
| 경로 | 스택 | 배포 |
|---|---|---|
| `web/` | Next.js App Router, Auth.js v5, `postgres` 드라이버, TypeScript | 학교 서버 (Docker) |
| `gateway/` | Python 3.12, FastAPI, httpx, asyncpg, uvicorn(uvloop), uv | 학교 서버 (Docker) |
| `db/migrations/` | 번호순 SQL (`0001_init.sql` …) | 학교 서버 Postgres (Docker) |
| `loadtest/` | k6 | — |

- 웹 ↔ 게이트웨이는 서로 호출하지 않는다. DB만 공유
- API 호출(`/v1/*`)은 웹을 거치지 않는다
- 배포는 루트 `docker-compose.yml` 하나로 web·gateway·db를 띄운다 (vLLM은 compose 밖에서 별도 실행)

## 명령어
```bash
# gateway
cd gateway
uv sync
uv run pytest
uv run ruff check . && uv run ruff format --check .
uv run uvicorn app.main:app --reload --port 8000
docker build -t serapi-gateway .

# web
cd web
npm install
npm run lint
npm test               # node --test (lib/*.test.ts)
npm run build
npm run dev            # localhost:3000

# 학교 서버 배포 (루트)
docker compose up -d --build

# db
psql "$DATABASE_URL" -f db/migrations/0001_init.sql

# 부하 테스트
k6 run -e BASE_URL=http://localhost:8000/v1 -e API_KEY=gsm-... loadtest/chat.js
```
포트: web 3000, gateway 8000, vLLM 8001, postgres 5432 (모두 127.0.0.1 바인딩).

## 워크플로우
1. `docs/plan.md`에서 현재 단계와 완료 기준 확인. **이전 단계 완료 기준이 다 체크되기 전에는 다음 단계로 가지 않는다**
2. `main`에서 `feat/<영역>-<기능>` 브랜치 생성 (영역: `web`, `gateway`, `db`, `docs`, `loadtest`)
   - 예: `feat/gateway-auth`, `fix/web-key-delete`
3. 작은 단위로 커밋 → 해당 영역의 테스트·린트 통과 확인
4. `main`에 `--no-ff` 머지, 브랜치 삭제
5. 단계가 끝나면 `docs/plan.md`의 체크리스트와 진행 현황 표 갱신 (`docs:` 커밋)

### 브랜치 규칙
- 작업 대상은 `main`과 `main`에서 딴 기능 브랜치뿐
- `develop`, `harness/*` 브랜치는 건드리지 않는다 (체크아웃·커밋·머지·삭제·푸시 금지)
- `harness/*`는 하네스 봇이 `.claude/`(에이전트·스킬·훅)를 동기화하는 브랜치 → 사용자가 직접 머지한다

### 커밋 규칙
- 한 줄 한글, 접두사 `feat:` / `fix:` / `refactor:` / `test:` / `docs:` / `chore:`
- **커밋 날짜는 사용자가 지정한다.** 지정받은 값으로 `GIT_AUTHOR_DATE`, `GIT_COMMITTER_DATE`를 둘 다 설정 (머지 커밋 포함). 지정이 없으면 커밋 전에 묻는다
- force push, 레포 이름 변경은 사용자 지시가 있을 때만

## 도메인 규칙 (위반 금지)
1. **키 원문 비저장**: DB에는 SHA-256 hex(`key_hash`)와 앞 8자(`prefix`), 그리고 사용자가 비밀번호를 정했을 때만 그 비밀번호로 암호화한 사본(`key_enc`, spec §4.1)뿐. 평문 키·비밀번호는 저장하지 않는다. 로그·에러에 키를 남기지 않는다
2. **학교 이메일 검증은 서버에서**: `signIn` 콜백에서 GitHub `/user/emails`를 조회해 `verified`이고 `@gsm.hs.kr`로 끝나는 이메일이 있어야 통과. GitHub 공개 프로필 이메일은 믿지 않는다
3. **소유권**: 웹 API는 항상 `user_id = 세션 사용자`로 조건을 건다. 남의 리소스는 404
4. **에러 형식**: 게이트웨이는 spec §8.7의 OpenAI 스타일 JSON과 `code`만 사용
5. **제한값은 환경변수**: 코드에 숫자를 박지 않는다 (spec §9.1 기본값)
6. **모델 비의존**: 게이트웨이는 `model`을 그대로 전달. 모델 이름을 코드에 하드코딩하지 않는다
7. **배포 크기**: 새 런타임 의존성 추가 전에 표준 라이브러리·기존 의존성으로 되는지 먼저 확인. 웹 UI 라이브러리·ORM·CSS 프레임워크 추가 금지
8. **비밀값**: `.env` 커밋 금지, 새 환경변수는 `.env.example`과 spec §9.1 표에 같이 추가

## 테스트
- gateway: pytest + httpx `ASGITransport`. vLLM은 가짜 업스트림(테스트용 ASGI 앱)으로 대체, DB는 키 조회 함수를 주입해 대체
- web: 키 생성·해시·도메인 검증 같은 순수 함수는 단위 테스트, 나머지는 `npm run build` + 수동 확인
- 실제 vLLM·DB가 필요한 테스트는 환경변수가 있을 때만 실행

## 문서 교차 검증
- 문서를 고치면 `requirements-report.md` · `plan.md` · `spec.md` · `README.md` · `CLAUDE.md` 사이의 용어·숫자·엔드포인트·환경변수 이름이 맞는지 확인
- 하네스 에이전트가 머지되어 있으면 `contradiction-finder`(문서 간 모순), `doc-polisher`(문서 다듬기)를 사용
