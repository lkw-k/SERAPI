"""vLLM 중계 — spec §8.5. 사용량 수집·기록은 5단계(spec §8.6)."""

import asyncio
import json

import httpx
from fastapi import Request, Response
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

from app.config import settings
from app.errors import APIError, upstream_unavailable

SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
# 본문 전체를 메모리에서 파싱·재직렬화하므로 상한을 둔다 (spec §8.2)
MAX_BODY_BYTES = 8 * 1024 * 1024


def upstream_headers() -> dict[str, str]:
    if settings.upstream_api_key:
        return {"Authorization": f"Bearer {settings.upstream_api_key}"}
    return {}


def _is_ok(r: httpx.Response) -> bool:
    return 200 <= r.status_code < 300


def _passthrough_error(r: httpx.Response) -> Response:
    """업스트림 4xx는 그대로 전달. 401·403(게이트웨이↔vLLM 설정 오류)·3xx·5xx는 502 (spec §8.2)"""
    if not 400 <= r.status_code < 500 or r.status_code in (401, 403):
        raise upstream_unavailable()
    headers = {"Retry-After": r.headers["retry-after"]} if "retry-after" in r.headers else None
    return Response(r.content, r.status_code, headers, media_type=r.headers.get("content-type"))


async def forward_get(request: Request, path: str) -> Response:
    try:
        r = await request.app.state.http.get(path, headers=upstream_headers())
    except httpx.HTTPError as e:
        raise upstream_unavailable() from e
    if not _is_ok(r):
        return _passthrough_error(r)
    return Response(r.content, r.status_code, media_type=r.headers.get("content-type"))


def _is_usage_only(line: str) -> bool:
    if '"usage"' not in line or not line.startswith("data: {"):
        return False
    try:
        chunk = json.loads(line[6:])
    except ValueError:
        return False  # 깨진 줄은 판단하지 않고 그대로 전달
    if not isinstance(chunk, dict):
        return False
    return chunk.get("choices") == [] and bool(chunk.get("usage"))


async def _read_body(request: Request) -> bytes:
    too_large = APIError(413, "request_too_large", "Request body is too large.")
    length = request.headers.get("content-length", "")
    if length.isdigit() and int(length) > MAX_BODY_BYTES:
        raise too_large
    buf = bytearray()
    async for chunk in request.stream():  # chunked 전송은 길이 헤더가 없어 읽으면서 센다
        buf += chunk
        if len(buf) > MAX_BODY_BYTES:
            raise too_large
    return bytes(buf)


async def _post_unless_disconnected(request: Request, http: httpx.AsyncClient, body: dict):
    """non-stream도 클라이언트가 끊기면 업스트림 요청을 취소한다 (GPU 생성 중단, spec §8.5)"""
    task = asyncio.create_task(
        http.post("/chat/completions", json=body, headers=upstream_headers())
    )
    while True:
        done, _ = await asyncio.wait({task}, timeout=1)
        if done:
            return task.result()
        if await request.is_disconnected():
            task.cancel()
            return None


def _reject_constant(name: str):
    raise ValueError(
        f"{name} is not valid JSON"
    )  # httpx가 NaN·Infinity를 직렬화하지 못해 500이 난다


async def chat_completions(request: Request) -> Response:
    try:
        body = json.loads(await _read_body(request), parse_constant=_reject_constant)
    except (ValueError, RecursionError):
        body = None
    if not isinstance(body, dict):
        raise APIError(400, "invalid_request", "Request body must be a JSON object.")
    if not isinstance(body.get("stream", False), bool):
        raise APIError(400, "invalid_request", "'stream' must be a boolean.")

    http: httpx.AsyncClient = request.app.state.http
    if body.get("stream") is not True:
        try:
            r = await _post_unless_disconnected(request, http, body)
        except httpx.HTTPError as e:
            raise upstream_unavailable() from e
        if r is None:
            return Response(status_code=499)  # 클라이언트가 이미 끊김
        if not _is_ok(r):
            return _passthrough_error(r)
        return Response(r.content, r.status_code, media_type="application/json")

    opts = body.get("stream_options")
    opts = opts if isinstance(opts, dict) else {}
    want_usage = opts.get("include_usage") is True
    body["stream_options"] = {**opts, "include_usage": True}

    req = http.build_request("POST", "/chat/completions", json=body, headers=upstream_headers())
    try:
        r = await http.send(req, stream=True)
    except httpx.HTTPError as e:
        raise upstream_unavailable() from e
    if not _is_ok(r):
        try:
            await r.aread()
        except httpx.HTTPError as e:
            raise upstream_unavailable() from e
        finally:
            await r.aclose()
        return _passthrough_error(r)

    async def relay():
        try:
            async for line in r.aiter_lines():
                if not want_usage and _is_usage_only(line):
                    continue
                yield line + "\n"
        except httpx.HTTPError:
            pass  # 스트림 시작 후 실패는 스트림 종료로 처리 (spec §8.5)
        finally:
            await r.aclose()

    # 끊김 시 relay()의 finally가 안 돌 수 있어 background로도 닫는다 (aclose 중복 호출 안전)
    return StreamingResponse(
        relay(),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
        background=BackgroundTask(r.aclose),
    )
