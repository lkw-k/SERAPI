import time
from contextlib import asynccontextmanager
from typing import Annotated

import asyncpg
import httpx
from fastapi import Depends, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from starlette.exceptions import HTTPException

from app import proxy
from app.auth import Key, require_key
from app.config import settings
from app.errors import APIError, api_error_handler, http_error_handler
from app.limits import Limiter
from app.usage import Record, UsageWriter


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL이 비어 있습니다 (spec §9.1)")
    # 커넥션 풀은 앱 수명 동안 한 번만 만든다 (spec §8.5, §8.8)
    timeout = httpx.Timeout(settings.upstream_timeout_s, connect=5)
    app.state.http = httpx.AsyncClient(base_url=settings.upstream_base_url, timeout=timeout)
    app.state.embed_http = httpx.AsyncClient(base_url=settings.embed_base_url, timeout=timeout)
    app.state.pool = await asyncpg.create_pool(settings.database_url, min_size=1, max_size=5)
    app.state.usage = UsageWriter(
        app.state.pool, settings.usage_flush_interval_s, settings.usage_batch_max
    )
    app.state.usage.start()
    app.state.limiter = Limiter(
        settings.rate_limit_rpm,
        settings.key_max_concurrency,
        settings.global_max_concurrency,
        settings.global_queue_timeout_s,
    )
    try:
        yield
    finally:
        await app.state.usage.close()  # 남은 기록 flush 후 풀을 닫는다
        await app.state.pool.close()
        await app.state.http.aclose()
        await app.state.embed_http.aclose()


app = FastAPI(
    title="SERAPI gateway", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan
)
app.add_exception_handler(APIError, api_error_handler)
app.add_exception_handler(HTTPException, http_error_handler)
if settings.cors_origins:  # 웹 /chat이 브라우저에서 직접 호출 (spec §8.5.1)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["Retry-After", "X-Serapi-Sources"],
    )


@app.get("/healthz")
async def healthz(request: Request) -> dict[str, str]:
    try:
        r = await request.app.state.http.get("/models", headers=proxy.upstream_headers(), timeout=2)
        upstream = "ok" if r.status_code == 200 else "down"
    except httpx.HTTPError:
        upstream = "down"
    return {"status": "ok", "upstream": upstream}


@app.get("/v1/models", dependencies=[Depends(require_key)])
async def models(request: Request) -> Response:
    return await proxy.forward_get(request, "/models")


def _recorder(request: Request, key: Key):
    """사용량 기록 콜백 record(status, model, usage) (spec §8.6)"""
    start = time.monotonic()

    def record(status: int, model: str | None = None, usage: dict | None = None) -> None:
        u = usage if isinstance(usage, dict) else {}
        latency_ms = int((time.monotonic() - start) * 1000)
        request.app.state.usage.record(
            Record(
                key.id,
                key.user_id,
                model,
                u.get("prompt_tokens"),
                u.get("completion_tokens"),
                status,
                latency_ms,
            )
        )

    return record


@app.post("/v1/embeddings")
async def embeddings(request: Request, key: Annotated[Key, Depends(require_key)]) -> Response:
    record = _recorder(request, key)
    release = lambda: None  # noqa: E731
    try:
        release = await request.app.state.limiter.acquire(key.id)
        return await proxy.embeddings(request, record)
    except APIError as e:
        record(e.status)
        raise
    finally:
        release()


@app.post("/v1/chat/completions")
async def chat_completions(request: Request, key: Annotated[Key, Depends(require_key)]) -> Response:
    record = _recorder(request, key)
    handed_off = False  # stream이면 슬롯 반환을 스트림 종료 시점으로 넘긴다
    release = lambda: None  # noqa: E731
    try:
        release = await request.app.state.limiter.acquire(key.id)
        resp = await proxy.chat_completions(request, record, release)
        handed_off = isinstance(resp, StreamingResponse)
        return resp
    except APIError as e:
        record(e.status)  # 인증 통과 후 실패(400·413·429·502·503 등)도 기록 (spec §8.6)
        raise
    finally:
        if not handed_off:
            release()
