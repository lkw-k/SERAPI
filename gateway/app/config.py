"""환경변수 설정 — 이름·기본값은 spec §9.1."""

import os
from dataclasses import dataclass


def _int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


@dataclass(frozen=True)
class Settings:
    database_url: str = os.environ.get("DATABASE_URL", "")
    upstream_base_url: str = os.environ.get("UPSTREAM_BASE_URL", "http://127.0.0.1:8001/v1")
    upstream_api_key: str = os.environ.get("UPSTREAM_API_KEY", "")
    upstream_timeout_s: int = _int("UPSTREAM_TIMEOUT_S", 300)
    embed_base_url: str = os.environ.get("EMBED_BASE_URL", "http://127.0.0.1:8081/v1")
    key_cache_ttl_s: int = _int("KEY_CACHE_TTL_S", 60)
    key_cache_max: int = _int("KEY_CACHE_MAX", 10000)
    rate_limit_rpm: int = _int("RATE_LIMIT_RPM", 20)
    key_max_concurrency: int = _int("KEY_MAX_CONCURRENCY", 2)
    global_max_concurrency: int = _int("GLOBAL_MAX_CONCURRENCY", 32)
    global_queue_timeout_s: int = _int("GLOBAL_QUEUE_TIMEOUT_S", 10)
    usage_flush_interval_s: int = _int("USAGE_FLUSH_INTERVAL_S", 2)
    usage_batch_max: int = _int("USAGE_BATCH_MAX", 500)
    searxng_url: str = os.environ.get("SEARXNG_URL", "").rstrip("/")
    web_search_results: int = _int("WEB_SEARCH_RESULTS", 5)
    web_search_timeout_s: int = _int("WEB_SEARCH_TIMEOUT_S", 5)
    web_fetch_pages: int = _int("WEB_FETCH_PAGES", 3)
    web_fetch_chars: int = _int("WEB_FETCH_CHARS", 1500)
    web_fetch_timeout_s: int = _int("WEB_FETCH_TIMEOUT_S", 4)
    cors_origins: tuple[str, ...] = tuple(
        o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()
    )


settings = Settings()
