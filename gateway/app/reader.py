"""웹 페이지 본문 읽기 — spec §8.5.2. 새 의존성 없이 httpx + 표준 라이브러리 HTML 파서."""

import asyncio
import ipaddress
import re
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import httpx

from app.config import settings

MAX_BYTES = 1 << 20
MAX_REDIRECTS = 3
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; SERAPI-reader/1.0; school LLM web search)",
    "Accept": "text/html,text/plain;q=0.9,*/*;q=0.1",
    "Accept-Language": "ko,en;q=0.8",
}
SKIP = {
    "script",
    "style",
    "noscript",
    "svg",
    "nav",
    "header",
    "footer",
    "aside",
    "form",
    "iframe",
    "template",
}
BLOCK = {
    "p",
    "div",
    "li",
    "br",
    "h1",
    "h2",
    "h3",
    "h4",
    "tr",
    "section",
    "article",
    "main",
    "td",
    "pre",
}


class _Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in SKIP:
            self.skip += 1
        elif tag in BLOCK:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in SKIP and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def html_text(html: str) -> str:
    p = _Text()
    try:
        p.feed(html)
        p.close()
    except Exception:  # 깨진 HTML이어도 여기까지 뽑은 걸 쓴다
        pass
    lines = (re.sub(r"[ \t\r\f\v\xa0]+", " ", x).strip() for x in "".join(p.parts).split("\n"))
    return "\n".join(x for x in lines if len(x) > 1)


async def _resolve(host: str) -> list[str]:
    infos = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
    return [i[4][0] for i in infos]


async def _public(url: str) -> bool:
    """http(s)이고 호스트가 공인 주소로만 풀리는지 (SSRF 방지, 접속 전 1차 확인)"""
    u = urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        return False
    try:
        addrs = await _resolve(u.hostname)
    except OSError:
        return False
    return bool(addrs) and all(ipaddress.ip_address(a.split("%")[0]).is_global for a in addrs)


def _connected_public(r: httpx.Response) -> bool:
    """실제로 접속한 IP가 공인 주소인지 (접속 후 2차 확인). 테스트의 가짜 전송엔 소켓이 없어 통과"""
    stream = r.extensions.get("network_stream")
    addr = stream.get_extra_info("server_addr") if stream else None
    return addr is None or ipaddress.ip_address(addr[0].split("%")[0]).is_global


async def _fetch(http: httpx.AsyncClient, url: str) -> str:
    for _ in range(MAX_REDIRECTS + 1):
        if not await _public(url):
            return ""
        async with http.stream(
            "GET", url, headers=HEADERS, timeout=settings.web_fetch_timeout_s
        ) as r:
            if not _connected_public(r):
                return ""  # DNS rebinding: 확인 뒤 사설 주소로 바뀌었으면 본문을 안 읽는다
            if r.is_redirect and r.headers.get("location"):
                url = urljoin(url, r.headers["location"])
                continue
            ctype = r.headers.get("content-type", "")
            if r.status_code != 200 or not ctype.startswith(("text/html", "text/plain")):
                return ""
            body = b""
            async for chunk in r.aiter_bytes():
                body += chunk
                if len(body) >= MAX_BYTES:
                    break
            text = body[:MAX_BYTES].decode(r.charset_encoding or "utf-8", errors="replace")
            return html_text(text) if ctype.startswith("text/html") else text.strip()
    return ""


async def read(http: httpx.AsyncClient, url: str) -> str:
    """본문 앞 WEB_FETCH_CHARS자. 못 열면 빈 문자열 (호출한 쪽이 검색 요약으로 대신)"""
    try:
        text = await asyncio.wait_for(_fetch(http, url), settings.web_fetch_timeout_s + 1)
    except (httpx.HTTPError, TimeoutError, LookupError, ValueError):
        return ""
    return text[: settings.web_fetch_chars]
