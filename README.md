# big-ton

새 서비스 준비 중.

## 구성

| 경로 | 스택 | 역할 |
| --- | --- | --- |
| `agent/` | Python 3.11, uv, FastAPI, Playwright | 브라우저 에이전트 |

## 실행

```bash
cd agent
cp .env.example .env
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

## 테스트

```bash
cd agent && uv run pytest && uv run ruff check . && uv run ruff format --check .
```
