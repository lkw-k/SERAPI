"""키 검증 + TTL 캐시 — spec §8.3."""

import hashlib
import time
from dataclasses import dataclass

import asyncpg
from fastapi import Request

from app.config import settings
from app.errors import APIError

_QUERY = """
SELECT k.id, k.user_id, k.revoked_at, k.disabled_at, u.is_blocked
FROM api_keys k JOIN users u ON u.id = k.user_id
WHERE k.key_hash = $1
"""


@dataclass(frozen=True)
class Key:
    id: object
    user_id: object
    revoked: bool
    blocked: bool
    disabled: bool = False


# key_hash -> (만료 시각, Key | None). 없는 키도 캐시해 무작위 대입 시 DB를 보호한다
_cache: dict[str, tuple[float, Key | None]] = {}


async def fetch_key(pool, key_hash: str) -> Key | None:
    row = await pool.fetchrow(_QUERY, key_hash)
    if row is None:
        return None
    return Key(
        row["id"],
        row["user_id"],
        row["revoked_at"] is not None,
        row["is_blocked"],
        row["disabled_at"] is not None,
    )


async def lookup(pool, key_hash: str) -> Key | None:
    now = time.monotonic()
    hit = _cache.get(key_hash)
    if hit and hit[0] > now:
        return hit[1]
    try:
        key = await fetch_key(pool, key_hash)
    except (OSError, asyncpg.PostgresError, asyncpg.InterfaceError) as e:
        # 실패 결과는 캐시하지 않는다 (spec §8.3)
        raise APIError(503, "db_unavailable", "The key database is unavailable.") from e
    _cache.pop(key_hash, None)
    if len(_cache) >= settings.key_cache_max:
        _cache.pop(next(iter(_cache)))  # 가장 오래 넣은 항목부터 버린다
    _cache[key_hash] = (now + settings.key_cache_ttl_s, key)
    return key


async def require_key(request: Request) -> Key:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    token = token.strip()
    if scheme.lower() != "bearer" or not token:
        raise APIError(401, "invalid_api_key", "Invalid API key.")
    key = await lookup(request.app.state.pool, hashlib.sha256(token.encode()).hexdigest())
    if key is None:
        raise APIError(401, "invalid_api_key", "Invalid API key.")
    if key.revoked:
        raise APIError(403, "key_revoked", "This API key has been revoked.")
    if key.disabled:
        raise APIError(403, "key_disabled", "This API key is turned off.")
    if key.blocked:
        raise APIError(403, "user_blocked", "This user has been blocked.")
    return key
