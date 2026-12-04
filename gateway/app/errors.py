"""OpenAI 스타일 에러 — spec §8.7."""

from fastapi import Request
from fastapi.responses import JSONResponse

_TYPES = {
    400: "invalid_request_error",
    401: "authentication_error",
    403: "permission_error",
    429: "rate_limit_error",
    502: "server_error",
    503: "server_error",
}


class APIError(Exception):
    def __init__(self, status: int, code: str, message: str, headers: dict | None = None):
        self.status, self.code, self.message, self.headers = status, code, message, headers


async def api_error_handler(_: Request, e: APIError) -> JSONResponse:
    body = {"error": {"message": e.message, "type": _TYPES[e.status], "code": e.code}}
    return JSONResponse(body, status_code=e.status, headers=e.headers)


def upstream_unavailable() -> APIError:
    return APIError(502, "upstream_unavailable", "The model server is unavailable.")
