"""사용량 배치 기록 — spec §8.6."""

import asyncio
import logging
from dataclasses import astuple, dataclass

log = logging.getLogger("serapi.usage")

_INSERT = """
INSERT INTO usage_logs
  (key_id, user_id, model, prompt_tokens, completion_tokens, status, latency_ms)
VALUES ($1, $2, $3, $4, $5, $6, $7)
"""
_TOUCH = "UPDATE api_keys SET last_used_at = now() WHERE id = ANY($1::uuid[])"


@dataclass(frozen=True)
class Record:
    key_id: object
    user_id: object
    model: str | None
    prompt_tokens: int | None
    completion_tokens: int | None
    status: int
    latency_ms: int


class UsageWriter:
    def __init__(self, pool, flush_interval_s: float, batch_max: int):
        self.pool = pool
        self.interval = flush_interval_s
        self.batch_max = batch_max
        self.queue: asyncio.Queue[Record] = asyncio.Queue(maxsize=10000)
        self.task: asyncio.Task | None = None
        self.pending: list[Record] = []  # 모으는 중인 배치 — 종료 시 이것까지 저장한다

    def record(self, rec: Record) -> None:
        try:
            self.queue.put_nowait(rec)
        except asyncio.QueueFull:
            log.warning("usage queue full, dropping record")

    def start(self) -> None:
        self.task = asyncio.create_task(self._run())

    async def close(self) -> None:
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        batch, self.pending = self.pending, []
        while not self.queue.empty():
            batch.append(self.queue.get_nowait())
        await self.flush(batch)

    async def _run(self) -> None:
        loop = asyncio.get_running_loop()
        while True:
            batch = self.pending = [await self.queue.get()]
            deadline = loop.time() + self.interval
            while len(batch) < self.batch_max:
                timeout = deadline - loop.time()
                if timeout <= 0:
                    break
                try:
                    batch.append(await asyncio.wait_for(self.queue.get(), timeout))
                except TimeoutError:
                    break
            await self.flush(batch)  # 저장 중 취소돼도 트랜잭션이 롤백되고 close()가 다시 저장
            self.pending = []

    async def flush(self, batch: list[Record]) -> None:
        if not batch:
            return
        try:
            async with self.pool.acquire() as con, con.transaction():
                await con.executemany(_INSERT, [astuple(r) for r in batch])
                await con.execute(_TOUCH, list({r.key_id for r in batch}))
        except Exception:
            # 요청 처리에 영향을 주지 않도록 버린다 (spec §8.6)
            log.exception("usage flush failed, dropped %d records", len(batch))
