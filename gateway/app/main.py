from contextlib import asynccontextmanager

import asyncpg
import httpx
from fastapi import Depends, FastAPI, Request, Response
from starlette.exceptions import HTTPException

from app import proxy
from app.auth import require_key
from app.config import settings
from app.errors import APIError, api_error_handler, http_error_handler


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL이 비어 있습니다 (spec §9.1)")
    # 커넥션 풀은 앱 수명 동안 한 번만 만든다 (spec §8.5, §8.8)
    timeout = httpx.Timeout(settings.upstream_timeout_s, connect=5)
    app.state.http = httpx.AsyncClient(base_url=settings.upstream_base_url, timeout=timeout)
    app.state.pool = await asyncpg.create_pool(settings.database_url, min_size=1, max_size=5)
    try:
        yield
    finally:
        await app.state.pool.close()
        await app.state.http.aclose()


app = FastAPI(
    title="SERAPI gateway", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan
)
app.add_exception_handler(APIError, api_error_handler)
app.add_exception_handler(HTTPException, http_error_handler)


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


@app.post("/v1/chat/completions", dependencies=[Depends(require_key)])
async def chat_completions(request: Request) -> Response:
    return await proxy.chat_completions(request)
