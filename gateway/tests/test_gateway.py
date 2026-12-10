"""게이트웨이 2단계 완료 기준 — DB·vLLM 대신 가짜 키 조회와 가짜 업스트림 사용."""

import asyncio
import hashlib
import json

import httpx
import openai
import pytest

from app import auth, reader
from app.main import app

GOOD, REVOKED, BLOCKED, OFF = "gsm-good", "gsm-revoked", "gsm-blocked", "gsm-off"
KEYS = {
    hashlib.sha256(GOOD.encode()).hexdigest(): auth.Key(1, 1, False, False),
    hashlib.sha256(REVOKED.encode()).hexdigest(): auth.Key(2, 1, True, False),
    hashlib.sha256(BLOCKED.encode()).hexdigest(): auth.Key(3, 2, False, True),
    hashlib.sha256(OFF.encode()).hexdigest(): auth.Key(4, 1, False, False, True),
}

COMPLETION = {
    "id": "c1",
    "object": "chat.completion",
    "created": 0,
    "model": "m",
    "choices": [
        {"index": 0, "message": {"role": "assistant", "content": "hi"}, "finish_reason": "stop"}
    ],
    "usage": {"prompt_tokens": 3, "completion_tokens": 1, "total_tokens": 4},
}


EMBEDDING = {
    "object": "list",
    "model": "e",
    "data": [{"object": "embedding", "index": 0, "embedding": [0.1, 0.2]}],
    "usage": {"prompt_tokens": 2, "total_tokens": 2},
}


def _chunk(choices, usage=None):
    c = {"id": "c1", "object": "chat.completion.chunk", "created": 0, "model": "m"}
    c["choices"] = choices
    if usage:
        c["usage"] = usage
    return "data: " + json.dumps(c) + "\n\n"


SSE = (
    _chunk([{"index": 0, "delta": {"content": "hi"}, "finish_reason": None}])
    + _chunk([{"index": 0, "delta": {}, "finish_reason": "stop"}])
    + _chunk([], COMPLETION["usage"])
    + "data: [DONE]\n\n"
)


class Upstream:
    """가짜 vLLM. mode: ok | down | badsse | <HTTP 상태 코드>"""

    def __init__(self):
        self.mode = "ok"
        self.last_body = None
        self.search_mode = "ok"
        self.search_q = None
        self.fetched = []

    def __call__(self, req: httpx.Request) -> httpx.Response:
        if self.mode == "down":
            raise httpx.ConnectError("down")
        if self.mode.isdigit():
            h = {"Retry-After": "7"} if self.mode == "429" else {}
            return httpx.Response(int(self.mode), json={"error": {"message": self.mode}}, headers=h)
        if self.mode == "badsse":
            body = 'data: {"usage": broken\n\n' + SSE
            return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})
        if req.url.host == "e.com":  # 가짜 웹 페이지 (본문 읽기)
            self.fetched.append(str(req.url))
            if req.url.path == "/0":
                html = (
                    "<html><nav>메뉴</nav><script>evil()</script><p>본문 첫 문단 입니다</p></html>"
                )
                return httpx.Response(200, text=html, headers={"content-type": "text/html"})
            if req.url.path == "/1":
                return httpx.Response(302, headers={"location": "http://internal/secret"})
            return httpx.Response(403)
        if req.url.host == "internal":
            self.fetched.append(str(req.url))
            return httpx.Response(200, text="SECRET", headers={"content-type": "text/plain"})
        if req.url.host == "searx":  # 가짜 SearXNG (spec §8.5.2)
            self.search_q = req.url.params.get("q")
            if self.search_mode == "fail":
                return httpx.Response(500)
            results = [
                {"title": f"T{i}", "url": f"https://e.com/{i}", "content": "c"} for i in range(9)
            ]
            return httpx.Response(200, json={"results": [{"url": "javascript:x"}, *results]})
        if req.url.path == "/v1/embeddings":
            self.last_body = json.loads(req.content)
            return httpx.Response(200, json=EMBEDDING)
        if req.url.path == "/v1/models":
            return httpx.Response(200, json={"object": "list", "data": [{"id": "m"}]})
        self.last_body = json.loads(req.content)
        if self.last_body.get("stream"):
            return httpx.Response(200, text=SSE, headers={"content-type": "text/event-stream"})
        return httpx.Response(200, json=COMPLETION)


@pytest.fixture
def upstream(monkeypatch):
    calls = []

    async def fake_fetch(_pool, key_hash):
        calls.append(key_hash)
        if key_hash == hashlib.sha256(b"gsm-dbdown").hexdigest():
            raise OSError("db down")
        return KEYS.get(key_hash)

    monkeypatch.setattr(auth, "fetch_key", fake_fetch)
    auth._cache.clear()
    up = Upstream()
    up.fetch_calls = calls
    app.state.pool = None
    up.records = []
    app.state.usage = type("FakeUsage", (), {"record": staticmethod(up.records.append)})()
    from app.limits import Limiter

    app.state.limiter = Limiter(1000, 100, 100, 1)
    app.state.http = httpx.AsyncClient(base_url="http://vllm/v1", transport=httpx.MockTransport(up))
    app.state.embed_http = httpx.AsyncClient(
        base_url="http://embed/v1", transport=httpx.MockTransport(up)
    )
    return up


def _client(key=None):
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    transport = httpx.ASGITransport(app=app)
    return httpx.AsyncClient(transport=transport, base_url="http://test", headers=headers)


def _sdk(key=GOOD):
    return openai.AsyncOpenAI(
        api_key=key, base_url="http://test/v1", http_client=_client(), max_retries=0
    )


async def test_healthz(upstream):
    async with _client() as c:
        assert (await c.get("/healthz")).json() == {"status": "ok", "upstream": "ok"}
        upstream.mode = "down"
        r = await c.get("/healthz")
    assert r.status_code == 200 and r.json()["upstream"] == "down"


@pytest.mark.parametrize(
    "key,status,code",
    [
        (None, 401, "invalid_api_key"),
        ("gsm-wrong", 401, "invalid_api_key"),
        (REVOKED, 403, "key_revoked"),
        (OFF, 403, "key_disabled"),
        (BLOCKED, 403, "user_blocked"),
    ],
)
async def test_auth_errors(upstream, key, status, code):
    async with _client(key) as c:
        r = await c.post("/v1/chat/completions", json={"model": "m", "messages": []})
    assert r.status_code == status
    assert r.json()["error"]["code"] == code


async def test_non_bearer_scheme(upstream):
    async with _client() as c:
        r = await c.get("/v1/models", headers={"Authorization": f"Basic {GOOD}"})
    assert r.status_code == 401


async def test_key_cache_hits_db_once(upstream):
    async with _client("gsm-wrong") as c:
        await c.get("/v1/models")
        await c.get("/v1/models")
    assert len(upstream.fetch_calls) == 1  # 없는 키도 캐시


async def test_models(upstream):
    models = await _sdk().models.list()
    assert [m.id for m in models.data] == ["m"]


async def test_non_stream_sdk(upstream):
    r = await _sdk().chat.completions.create(model="m", messages=[{"role": "user", "content": "x"}])
    assert r.choices[0].message.content == "hi"
    assert r.usage.total_tokens == 4


async def test_stream_hides_usage_unless_requested(upstream):
    stream = await _sdk().chat.completions.create(
        model="m", messages=[{"role": "user", "content": "x"}], stream=True
    )
    chunks = [c async for c in stream]
    assert upstream.last_body["stream_options"] == {"include_usage": True}
    assert "".join(c.choices[0].delta.content or "" for c in chunks) == "hi"
    assert all(c.choices for c in chunks)  # usage 전용 청크 없음


async def test_stream_includes_usage_when_requested(upstream):
    stream = await _sdk().chat.completions.create(
        model="m",
        messages=[{"role": "user", "content": "x"}],
        stream=True,
        stream_options={"include_usage": True},
    )
    chunks = [c async for c in stream]
    assert chunks[-1].choices == [] and chunks[-1].usage.total_tokens == 4


async def test_body_not_object(upstream):
    async with _client(GOOD) as c:
        r1 = await c.post("/v1/chat/completions", content=b"[1]")
        r2 = await c.post("/v1/chat/completions", content=b"not json")
    assert r1.status_code == r2.status_code == 400
    assert r1.json()["error"]["type"] == "invalid_request_error"


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize("mode", ["down", "500"])
async def test_upstream_unavailable(upstream, mode, stream):
    upstream.mode = mode
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json={"model": "m", "stream": stream})
    assert r.status_code == 502
    assert r.json()["error"]["code"] == "upstream_unavailable"


@pytest.mark.parametrize("stream", [False, True])
async def test_upstream_4xx_passthrough(upstream, stream):
    upstream.mode = "404"
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json={"model": "x", "stream": stream})
    assert r.status_code == 404 and r.json() == {"error": {"message": "404"}}


@pytest.mark.parametrize("header", [f"bearer {GOOD}", f"Bearer  {GOOD} "])
async def test_bearer_case_and_spaces(upstream, header):
    async with _client() as c:
        r = await c.get("/v1/models", headers={"Authorization": header})
    assert r.status_code == 200


async def test_db_error_503_not_cached(upstream):
    async with _client("gsm-dbdown") as c:
        r1 = await c.get("/v1/models")
        r2 = await c.get("/v1/models")
    assert r1.status_code == 503 and r1.json()["error"]["code"] == "db_unavailable"
    assert r2.status_code == 503 and len(upstream.fetch_calls) == 2  # 실패는 캐시하지 않음


@pytest.mark.parametrize("raw", [b'{"model":"m","x":NaN}', b'{"model":"m","stream":"true"}'])
async def test_invalid_body_400(upstream, raw):
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", content=raw)
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_request"


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize("mode", ["302", "401", "403"])
async def test_upstream_redirect_or_auth_is_502(upstream, mode, stream):
    upstream.mode = mode
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json={"model": "m", "stream": stream})
    assert r.status_code == 502


async def test_broken_sse_line_does_not_kill_stream(upstream):
    upstream.mode = "badsse"
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json={"model": "m", "stream": True})
    assert r.status_code == 200 and r.text.rstrip().endswith("data: [DONE]")


async def test_405_openai_format(upstream):
    async with _client(GOOD) as c:
        r = await c.get("/v1/chat/completions")
    assert r.status_code == 405 and r.json()["error"]["code"] == "method_not_allowed"


async def test_body_too_large_413(upstream, monkeypatch):
    monkeypatch.setattr("app.proxy.MAX_BODY_BYTES", 100)
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json={"model": "m", "x": "a" * 200})
    assert r.status_code == 413 and r.json()["error"]["code"] == "request_too_large"


async def test_deep_nesting_400(upstream):
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", content=b"[" * 100_000)
    assert r.status_code == 400


async def test_upstream_429_keeps_retry_after(upstream):
    upstream.mode = "429"
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json={"model": "m"})
    assert r.status_code == 429 and r.headers["retry-after"] == "7"


async def test_usage_non_stream(upstream):
    await _sdk().chat.completions.create(model="m", messages=[{"role": "user", "content": "x"}])
    (rec,) = upstream.records
    assert (rec.key_id, rec.status, rec.model) == (1, 200, "m")
    assert (rec.prompt_tokens, rec.completion_tokens) == (3, 1)


async def test_usage_stream_counts_tokens_even_if_client_hides_usage(upstream):
    stream = await _sdk().chat.completions.create(
        model="m", messages=[{"role": "user", "content": "x"}], stream=True
    )
    [c async for c in stream]
    (rec,) = upstream.records
    assert (rec.status, rec.prompt_tokens, rec.completion_tokens) == (200, 3, 1)


async def test_usage_errors_recorded_but_not_401(upstream):
    upstream.mode = "500"
    async with _client(GOOD) as c:
        await c.post("/v1/chat/completions", json={"model": "m"})
        await c.post("/v1/chat/completions", content=b"[]")
    async with _client("gsm-wrong") as c:
        await c.post("/v1/chat/completions", json={"model": "m"})
    assert [r.status for r in upstream.records] == [502, 400]


class FakePool:
    def __init__(self):
        self.rows, self.touched = [], []

    def acquire(self):
        pool = self

        class Con:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            def transaction(self):
                return self

            async def executemany(self, _sql, rows):
                pool.rows += rows

            async def execute(self, _sql, ids):
                pool.touched += ids

        return Con()


async def test_usage_writer_flushes_pending_batch_on_close():
    from app.usage import Record, UsageWriter

    pool = FakePool()
    w = UsageWriter(pool, flush_interval_s=60, batch_max=500)
    w.start()
    for i in range(3):
        w.record(Record("k", "u", "m", 1, 2, 200, i))
    await asyncio.sleep(0.01)  # 첫 기록은 _run이 꺼내 모으는 중
    await w.close()
    assert len(pool.rows) == 3 and pool.touched == ["k"]


async def test_limiter_token_bucket_and_retry_after():
    from app.errors import APIError
    from app.limits import Limiter

    lim = Limiter(rpm=2, key_concurrency=10, global_concurrency=10, queue_timeout_s=1)
    (await lim.acquire("k"))()
    (await lim.acquire("k"))()
    with pytest.raises(APIError) as e:
        await lim.acquire("k")
    assert e.value.status == 429 and e.value.headers["Retry-After"] == "30"
    (await lim.acquire("other"))()  # 키마다 따로


async def test_limiter_key_concurrency_and_release_once():
    from app.errors import APIError
    from app.limits import Limiter

    lim = Limiter(rpm=100, key_concurrency=2, global_concurrency=10, queue_timeout_s=1)
    r1 = await lim.acquire("k")
    await lim.acquire("k")
    with pytest.raises(APIError) as e:
        await lim.acquire("k")
    assert e.value.status == 429 and e.value.headers["Retry-After"] == "1"
    r1()
    r1()  # 중복 호출해도 한 번만 반환
    await lim.acquire("k")
    assert lim.active["k"] == 2


async def test_limiter_global_queue_timeout_503():
    from app.errors import APIError
    from app.limits import Limiter

    lim = Limiter(rpm=100, key_concurrency=10, global_concurrency=1, queue_timeout_s=0.05)
    await lim.acquire("a")
    with pytest.raises(APIError) as e:
        await lim.acquire("b")
    assert e.value.status == 503 and e.value.code == "over_capacity"
    assert "b" not in lim.active  # 실패하면 카운트도 되돌린다


async def test_rate_limit_through_api_releases_after_stream(upstream):
    from app.limits import Limiter

    app.state.limiter = Limiter(
        rpm=1000, key_concurrency=1, global_concurrency=10, queue_timeout_s=1
    )
    for _ in range(3):  # 동시성 1이어도 순차 요청은 슬롯이 반환돼 계속 통과
        stream = await _sdk().chat.completions.create(
            model="m", messages=[{"role": "user", "content": "x"}], stream=True
        )
        [c async for c in stream]
        await _sdk().chat.completions.create(model="m", messages=[{"role": "user", "content": "x"}])
    assert app.state.limiter.active == {}
    app.state.limiter = Limiter(rpm=1, key_concurrency=5, global_concurrency=10, queue_timeout_s=1)
    async with _client(GOOD) as c:
        await c.post("/v1/chat/completions", json={"model": "m"})
        r = await c.post("/v1/chat/completions", json={"model": "m"})
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"
    assert r.headers["retry-after"] == "60" and upstream.records[-1].status == 429


@pytest.fixture
def searx(monkeypatch):
    import dataclasses

    from app import search

    monkeypatch.setattr(
        search, "settings", dataclasses.replace(search.settings, searxng_url="http://searx")
    )

    async def fake_resolve(host):  # 실제 DNS 대신: internal만 사설 주소
        return ["10.0.0.5"] if host == "internal" else ["93.184.216.34"]

    monkeypatch.setattr(reader, "_resolve", fake_resolve)


def _sources(r):
    import base64

    return json.loads(base64.b64decode(r.headers["x-serapi-sources"]))


async def test_web_search_adds_results_and_date(upstream, searx):
    body = {
        "model": "m",
        "messages": [{"role": "user", "content": "오늘 뉴스"}],
        "web_search": True,
    }
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json=body)
        rs = await c.post("/v1/chat/completions", json={**body, "stream": True})
    assert r.status_code == 200 and rs.status_code == 200
    assert upstream.search_q == "오늘 뉴스"
    sent = upstream.last_body
    assert "web_search" not in sent and sent["model"] == "m"  # 확장 필드는 빼고 모델은 그대로
    system = sent["messages"][0]
    assert system["role"] == "system" and "Asia/Seoul" in system["content"]
    assert (
        "[1] T0" in system["content"]
        and "[5] T4" in system["content"]
        and "T5" not in system["content"]
    )
    assert "javascript:" not in system["content"]
    assert (
        _sources(r)
        == _sources(rs)
        == [{"title": f"T{i}", "url": f"https://e.com/{i}"} for i in range(5)]
    )


async def test_web_search_merges_existing_system(upstream, searx):
    msgs = [
        {"role": "system", "content": "짧게"},
        {"role": "user", "content": [{"type": "text", "text": "환율"}]},
    ]
    async with _client(GOOD) as c:
        await c.post(
            "/v1/chat/completions", json={"model": "m", "messages": msgs, "web_search": True}
        )
    sent = upstream.last_body["messages"]
    assert (
        len(sent) == 2
        and sent[0]["content"].startswith("짧게\n\n현재 날짜")
        and upstream.search_q == "환율"
    )


async def test_web_search_failure_still_answers(upstream, searx):
    upstream.search_mode = "fail"
    body = {"model": "m", "messages": [{"role": "user", "content": "x"}], "web_search": True}
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json=body)
    assert r.status_code == 200 and "x-serapi-sources" not in r.headers
    assert "검색 결과가 없습니다" in upstream.last_body["messages"][0]["content"]


async def test_web_search_errors(upstream):
    msgs = [{"role": "user", "content": "x"}]
    async with _client(GOOD) as c:
        off = await c.post(
            "/v1/chat/completions", json={"model": "m", "messages": msgs, "web_search": True}
        )
        bad = await c.post(
            "/v1/chat/completions", json={"model": "m", "messages": msgs, "web_search": "yes"}
        )
        no = await c.post(
            "/v1/chat/completions", json={"model": "m", "messages": msgs, "web_search": False}
        )
    assert off.status_code == 400 and off.json()["error"]["code"] == "web_search_unavailable"
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "invalid_request"
    assert no.status_code == 200 and "web_search" not in upstream.last_body


async def test_web_search_reads_pages_and_blocks_internal(upstream, searx):
    body = {"model": "m", "messages": [{"role": "user", "content": "q"}], "web_search": True}
    async with _client(GOOD) as c:
        r = await c.post("/v1/chat/completions", json=body)
    assert r.status_code == 200
    system = upstream.last_body["messages"][0]["content"]
    assert "본문 첫 문단 입니다" in system  # 본문을 읽어 요약 대신 넣음
    assert "evil()" not in system and "메뉴" not in system
    assert "SECRET" not in system  # 사설 주소로 가는 리다이렉트는 거부
    assert sorted(upstream.fetched) == [
        f"https://e.com/{i}" for i in range(5)
    ]  # 결과 5개 모두 시도


async def test_reader_rejects_non_public_urls(monkeypatch):
    async def resolve(host):
        hosts = {"lo": ["127.0.0.1"], "v6": ["::1"], "meta": ["169.254.169.254"]}
        return hosts.get(host, ["8.8.8.8"])

    monkeypatch.setattr(reader, "_resolve", resolve)
    for url in ["http://lo/", "http://v6/", "http://meta/", "file:///etc/passwd", "ftp://x/"]:
        assert not await reader._public(url)
    assert await reader._public("https://example.com/")


def test_reader_checks_connected_ip():
    class Stream:
        def __init__(self, ip):
            self.ip = ip

        def get_extra_info(self, name):
            return (self.ip, 80) if name == "server_addr" else None

    def resp(ip):
        return httpx.Response(200, extensions={"network_stream": Stream(ip)})

    assert not reader._connected_public(resp("10.0.0.187"))  # DNS rebinding으로 내부에 붙은 경우
    assert not reader._connected_public(resp("127.0.0.1"))
    assert reader._connected_public(resp("93.184.216.34"))


async def test_embeddings_sdk_and_usage(upstream):
    r = await _sdk().embeddings.create(model="e", input="안녕", encoding_format="float")
    assert r.data[0].embedding == [0.1, 0.2]
    assert upstream.last_body == {"model": "e", "input": "안녕", "encoding_format": "float"}
    (rec,) = upstream.records
    assert (rec.key_id, rec.status, rec.model, rec.prompt_tokens) == (1, 200, "e", 2)


async def test_embeddings_errors(upstream):
    async with _client() as c:
        assert (await c.post("/v1/embeddings", json={"input": "x"})).status_code == 401
    upstream.mode = "down"
    async with _client(GOOD) as c:
        r = await c.post("/v1/embeddings", json={"model": "e", "input": "x"})
    assert r.status_code == 502 and r.json()["error"]["code"] == "upstream_unavailable"
    assert [rec.status for rec in upstream.records] == [502]
