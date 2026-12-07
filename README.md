# SERAPI

학교 서버의 Gemma 4 26B 모델을 **Google AI Studio처럼** 쓰게 하는 API 키 발급 서비스.

- GitHub로 로그인 (학교 이메일 `@gsm.hs.kr`이 인증된 계정만)
- 웹: https://serapi.https.gsmsv.site/team-aing/serapi · API base_url: `https://serapi-api.https.gsmsv.site/v1` → API 키 발급 → OpenAI 호환 API로 학교 서버 모델 호출
- 목적: 구현 방식 학습 (릴리즈용 아님) — 구조가 명확하고 각 부분을 설명할 수 있는 것을 우선
- 학교 서버에 올리므로 배포 크기는 작게, 성능은 좋게

## 구조
```
            ┌──────────────── 학교 서버 (docker compose, 127.0.0.1 바인딩) ────────────────┐
[브라우저] ─HTTPS→ GSMSV ─→ [web :3000  Next.js 프론트 + 웹 API] ──키 해시 저장──┐
                            │                                                 ▼
[사용자 앱] ─Bearer 키→ GSMSV ─→ [gateway :8000  FastAPI] ─키 조회(캐시)·사용량─▶ [db :5432 Postgres]
                            │            └──중계──▶ [vLLM :8001  OpenAI 호환]
            └──────────────────────────────────────────────────────────────────────┘
```

| 경로 | 스택 | 역할 |
|---|---|---|
| `web/` | Next.js (App Router), Auth.js, `postgres` | 프론트(페이지) + 웹 API: 로그인, 키 발급·목록·폐기, 사용법, 사용량 |
| `gateway/` | Python 3.12, FastAPI, httpx, asyncpg, uv | 키 검증, 속도 제한, vLLM 중계, 사용량 기록 |
| `db/migrations/` | SQL | Postgres 스키마 |
| `docker-compose.yml` | Docker | 학교 서버에서 web·gateway·db 실행 |
| `loadtest/` | k6 | 동시 50명 × 5분 부하 테스트 |
| `docs/` | — | 요구사항, 개발 계획, 부하 테스트 결과 |

- 모두 학교 서버에 배포한다. 외부 접속은 GSMSV HTTPS 중계
- API 호출은 웹을 거치지 않는다. 사용자 앱이 게이트웨이를 직접 호출한다
- 웹과 게이트웨이는 DB만 공유한다 (서로 호출하지 않음)

## 사용 예시
```python
from openai import OpenAI

client = OpenAI(base_url="https://<GSMSV 도메인>/v1", api_key="gsm-...")
r = client.chat.completions.create(
    model="gemma-4-26b-a4b-it",
    messages=[{"role": "user", "content": "안녕"}],
)
print(r.choices[0].message.content)
```
- 기본 제한: 1인당 키 3개, 키당 분당 20요청, 키당 동시 2요청
- 키는 서버·스크립트에서만 사용 (브라우저 프론트엔드에 넣지 말 것)

## 문서
- [요구사항 확인 보고서](docs/requirements-report.md)
- [단계별 개발 계획서](docs/plan.md)
- [기술 스펙](spec.md)
- [개발 규칙 (Claude Code용)](CLAUDE.md)
