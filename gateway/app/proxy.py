"""vLLM 중계 — spec §8.5. 사용량 수집·기록은 5단계(spec §8.6)."""

import json

import httpx
from fastapi import Request, Response
from fastapi.responses import StreamingResponse

from app.config import settings
from app.errors import APIError, upstream_unavailable

SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def upstream_headers() -> dict[str, str]:
    if settings.upstream_api_key:
        return {"Authorization": f"Bearer {settings.upstream_api_key}"}
    return {}


def _passthrough_error(r: httpx.Response) -> Response:
    """업스트림 4xx는 그대로 전달, 5xx는 502."""
    if r.status_code >= 500:
        raise upstream_unavailable()
    return Response(r.content, r.status_code, media_type=r.headers.get("content-type"))


async def forward_get(request: Request, path: str) -> Response:
    try:
        r = await request.app.state.http.get(path, headers=upstream_headers())
    except httpx.TransportError as e:
        raise upstream_unavailable() from e
    if r.status_code >= 400:
        return _passthrough_error(r)
    return Response(r.content, r.status_code, media_type=r.headers.get("content-type"))


def _is_usage_only(line: str) -> bool:
    if '"usage"' not in line or not line.startswith("data: {"):
        return False
    chunk = json.loads(line[6:])
    return chunk.get("choices") == [] and bool(chunk.get("usage"))


async def chat_completions(request: Request) -> Response:
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise APIError(400, "invalid_request", "Request body must be a JSON object.")

    http: httpx.AsyncClient = request.app.state.http
    if body.get("stream") is not True:
        try:
            r = await http.post("/chat/completions", json=body, headers=upstream_headers())
        except httpx.TransportError as e:
            raise upstream_unavailable() from e
        if r.status_code >= 400:
            return _passthrough_error(r)
        return Response(r.content, r.status_code, media_type="application/json")

    opts = body.get("stream_options")
    opts = opts if isinstance(opts, dict) else {}
    want_usage = opts.get("include_usage") is True
    body["stream_options"] = {**opts, "include_usage": True}

    req = http.build_request("POST", "/chat/completions", json=body, headers=upstream_headers())
    try:
        r = await http.send(req, stream=True)
    except httpx.TransportError as e:
        raise upstream_unavailable() from e
    if r.status_code >= 400:
        try:
            await r.aread()
        finally:
            await r.aclose()
        return _passthrough_error(r)

    async def relay():
        # 클라이언트가 끊으면 이 제너레이터가 취소되고 finally에서 업스트림을 닫는다
        try:
            async for line in r.aiter_lines():
                if not want_usage and _is_usage_only(line):
                    continue
                yield line + "\n"
        except httpx.TransportError:
            pass  # 스트림 시작 후 실패는 스트림 종료로 처리 (spec §8.5)
        finally:
            await r.aclose()

    return StreamingResponse(relay(), media_type="text/event-stream", headers=SSE_HEADERS)
