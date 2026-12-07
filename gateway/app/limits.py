"""속도 제한 — spec §8.4. 단일 프로세스 인메모리 (uvicorn 워커 1개 전제)."""

import asyncio
import math
import time
from collections.abc import Callable

from app.errors import APIError


class Limiter:
    def __init__(
        self, rpm: int, key_concurrency: int, global_concurrency: int, queue_timeout_s: float
    ):
        self.capacity = float(rpm)
        self.refill = rpm / 60  # 초당 보충 토큰
        self.key_concurrency = key_concurrency
        self.queue_timeout_s = queue_timeout_s
        self.global_sem = asyncio.Semaphore(global_concurrency)
        self.active: dict[object, int] = {}
        self.buckets: dict[object, tuple[float, float]] = {}  # key -> (토큰, 마지막 갱신 시각)

    def _take_token(self, key) -> None:
        now = time.monotonic()
        tokens, last = self.buckets.get(key, (self.capacity, now))
        tokens = min(self.capacity, tokens + (now - last) * self.refill)
        if tokens < 1:
            self.buckets[key] = (tokens, now)
            retry = math.ceil((1 - tokens) / self.refill)
            raise APIError(429, "rate_limited", "Rate limit exceeded.", {"Retry-After": str(retry)})
        self.buckets[key] = (tokens - 1, now)

    def _dec(self, key) -> None:
        n = self.active.get(key, 0) - 1
        if n > 0:
            self.active[key] = n
        else:
            self.active.pop(key, None)

    async def acquire(self, key) -> Callable[[], None]:
        """통과하면 반환 함수를 돌려준다. 응답이 끝나거나 끊길 때 호출 (중복 호출 안전)"""
        if self.active.get(key, 0) >= self.key_concurrency:
            raise APIError(
                429, "rate_limited", "Too many concurrent requests.", {"Retry-After": "1"}
            )
        self._take_token(key)
        self.active[key] = self.active.get(key, 0) + 1
        try:
            await asyncio.wait_for(self.global_sem.acquire(), self.queue_timeout_s)
        except TimeoutError:
            self._dec(key)
            raise APIError(503, "over_capacity", "The server is busy. Try again later.") from None
        except BaseException:
            self._dec(key)
            raise

        released = False

        def release() -> None:
            nonlocal released
            if not released:
                released = True
                self._dec(key)
                self.global_sem.release()

        return release
