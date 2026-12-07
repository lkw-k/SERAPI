"""OpenAI 스타일 에러 — spec §8.7."""

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

_TYPES = {
    400: "invalid_request_error",
    404: "invalid_request_error",
    405: "invalid_request_error",
    401: "authentication_error",
    403: "permission_error",
    413: "invalid_request_error",
    429: "rate_limit_error",
    502: "server_error",
    503: "server_error",
}


class APIError(Exception):
    def __init__(self, status: int, code: str, message: str, headers: dict | None = None):
        self.status, self.code, self.message, self.headers = status, code, message, headers


async def api_error_handler(_: Request, e: APIError) -> JSONResponse:
    body = {
        "error": {
            "message": e.message,
            "type": _TYPES.get(e.status, "server_error"),
            "code": e.code,
        }
    }
    return JSONResponse(body, status_code=e.status, headers=e.headers)


_HTTP_CODES = {404: "not_found", 405: "method_not_allowed"}


async def http_error_handler(request: Request, e: HTTPException) -> JSONResponse:
    """FastAPI 기본 404·405 등도 OpenAI 형식으로 (spec §8.2)"""
    code = _HTTP_CODES.get(e.status_code, "http_error")
    return await api_error_handler(request, APIError(e.status_code, code, str(e.detail), e.headers))


def upstream_unavailable() -> APIError:
    return APIError(502, "upstream_unavailable", "The model server is unavailable.")
