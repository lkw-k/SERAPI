"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { parseSSE } from "@/lib/chat-stream";
import { linkify } from "@/lib/linkify";
import { Arrow, KeyRound, Sparkles, X } from "../_ui/icons";

type Source = { title: string; url: string };
type Msg = { role: "user" | "assistant"; content: string; reasoning?: string; error?: boolean; sources?: Source[] };
type Meta = { latency?: number; prompt?: number; completion?: number };

// 탭을 닫으면 사라지는 저장소. 키 원문은 서버에 저장하지 않으므로 학생 브라우저 안에서만 들고 있는다 (spec §7)
export const KEY_STORE = "serapi_key";
const SAMPLES = ["파이썬으로 피보나치 함수를 짜 줘", "REST API와 GraphQL 차이를 표로 정리해 줘", "자기소개서 첫 문장 3가지 써 줘"];

export default function Chat({ baseUrl, model }: { baseUrl: string; model: string }) {
  const [key, setKey] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [meta, setMeta] = useState<Meta>({});
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem(KEY_STORE) ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage는 브라우저에서만 읽을 수 있다
    setKey(saved);
    setEditingKey(!saved);
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs]);

  function saveKey(v: string) {
    const k = v.trim();
    setKey(k);
    if (k) sessionStorage.setItem(KEY_STORE, k);
    else sessionStorage.removeItem(KEY_STORE);
    setEditingKey(!k);
  }

  async function send(text: string) {
    const q = text.trim();
    if (!q || streaming || !key) return;
    const history: Msg[] = [...msgs.filter((m) => !m.error), { role: "user", content: q }];
    setMsgs([...history, { role: "assistant", content: "" }]);
    setInput("");
    setStreaming(true);
    setMeta({});
    const started = performance.now();
    const patch = (f: (m: Msg) => Msg) => setMsgs((all) => [...all.slice(0, -1), f(all[all.length - 1])]);
    abort.current = new AbortController();
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: history.map(({ role, content }) => ({ role, content })),
          stream: true,
          stream_options: { include_usage: true },
          chat_template_kwargs: { enable_thinking: thinking },
          web_search: webSearch,
        }),
        signal: abort.current.signal,
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => null);
        const why = res.status === 401 ? "키가 틀렸습니다. 위에서 키를 다시 넣어 주세요." : j?.error?.message ?? `요청 실패 (${res.status})`;
        if (res.status === 401) setEditingKey(true);
        patch((m) => ({ ...m, content: why, error: true }));
        return;
      }
      const sources = decodeSources(res.headers.get("X-Serapi-Sources"));
      if (sources) patch((m) => ({ ...m, sources }));
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const r = parseSSE(buf + dec.decode(value, { stream: true }));
        buf = r.rest;
        for (const d of r.deltas) {
          if (d.content || d.reasoning)
            patch((m) => ({ ...m, content: m.content + (d.content ?? ""), reasoning: (m.reasoning ?? "") + (d.reasoning ?? "") || undefined }));
          if (d.usage) setMeta((x) => ({ ...x, prompt: d.usage!.prompt_tokens, completion: d.usage!.completion_tokens }));
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        patch((m) => ({ ...m, content: m.content || "게이트웨이에 연결할 수 없습니다.", error: !m.content }));
    } finally {
      setMeta((x) => ({ ...x, latency: Math.round(performance.now() - started) }));
      setStreaming(false);
      abort.current = null;
    }
  }

  return (
    <main className="page chat-page">
      <div className="page-head">
        <div>
          <h1>채팅</h1>
          <p>학교 서버 Gemma 4와 바로 대화해 보세요. 내 API 키로 호출되고 사용량에 기록됩니다.</p>
        </div>
        <div className="chat-tools">
          <label className="switch" title="최신 정보를 검색해서 답합니다 (출처 표시)">
            <input type="checkbox" checked={webSearch} onChange={(e) => setWebSearch(e.target.checked)} />
            <span aria-hidden="true" />
            웹 검색
          </label>
          <label className="switch">
            <input type="checkbox" checked={thinking} onChange={(e) => setThinking(e.target.checked)} />
            <span aria-hidden="true" />
            생각하기
          </label>
          <button className="btn btn-soft" onClick={() => (abort.current?.abort(), setMsgs([]), setMeta({}))} disabled={!msgs.length}>
            새 대화
          </button>
        </div>
      </div>

      <div className="key-pill">
        <KeyRound size={14} />
        {editingKey ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveKey(new FormData(e.currentTarget).get("key") as string);
            }}
          >
            <input name="key" className="input" type="password" placeholder="gsm-로 시작하는 API 키" defaultValue={key} aria-label="API 키" autoComplete="off" required />
            <button className="btn btn-primary" type="submit">
              사용
            </button>
          </form>
        ) : (
          <>
            <span>
              사용할 키 <code>{key.slice(0, 8)}••••</code>
            </span>
            <button className="btn btn-ghost" onClick={() => setEditingKey(true)}>
              변경
            </button>
            <button className="icon-btn" onClick={() => saveKey("")} aria-label="키 지우기" title="키 지우기">
              <X size={14} />
            </button>
          </>
        )}
        <span className="key-pill-note">
          키가 없나요? <Link href="/keys">API 키 만들기</Link>
        </span>
      </div>

      <section className="card chat-card" aria-label="대화">
        <div className="chat-log" aria-live="polite">
          {msgs.length === 0 ? (
            <div className="chat-empty">
              <span className="auth-icon">
                <Sparkles size={24} />
              </span>
              <h2>무엇이든 물어보세요</h2>
              <div className="chips">
                {SAMPLES.map((s) => (
                  <button key={s} className="chip-btn" onClick={() => send(s)} disabled={!key}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            msgs.map((m, i) => (
              <div key={i} className={`bubble ${m.role}${m.error ? " err" : ""}`}>
                {m.reasoning && (
                  <details className="think" open={streaming && i === msgs.length - 1 && !m.content}>
                    <summary>생각 과정</summary>
                    <p>{m.reasoning}</p>
                  </details>
                )}
                {m.content ? <Linked text={m.content} /> : streaming && i === msgs.length - 1 ? <span className="dots" aria-label="답변 중" /> : null}
                {m.sources && (
                  <ol className="sources" aria-label="출처">
                    {m.sources.map((s) => (
                      <li key={s.url}>
                        <a href={s.url} target="_blank" rel="noopener noreferrer">
                          {s.title}
                        </a>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ))
          )}
          <div ref={end} />
        </div>

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <textarea
            className="input"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={key ? "메시지 입력 (Shift+Enter 줄바꿈)" : "먼저 위에 API 키를 넣어 주세요"}
            aria-label="메시지"
            disabled={!key}
          />
          {streaming ? (
            <button type="button" className="send stop" onClick={() => abort.current?.abort()} aria-label="중지">
              <span />
            </button>
          ) : (
            <button type="submit" className="send" disabled={!key || !input.trim()} aria-label="보내기">
              <Arrow size={18} />
            </button>
          )}
        </form>
        <div className="chat-meta">
          <span>{model}</span>
          <span>
            {meta.latency !== undefined && `지연 ${(meta.latency / 1000).toFixed(1)}초`}
            {meta.completion !== undefined && ` · 토큰 입력 ${meta.prompt} / 출력 ${meta.completion}`}
          </span>
        </div>
      </section>
    </main>
  );
}

// 게이트웨이가 붙여 주는 검색 출처: [{title,url}] JSON의 UTF-8 base64 (spec §8.5.2)
function decodeSources(h: string | null): Source[] | undefined {
  if (!h) return;
  try {
    const list = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(h), (c) => c.charCodeAt(0))));
    return Array.isArray(list) ? list.filter((s) => typeof s?.url === "string" && /^https?:\/\//.test(s.url)) : undefined;
  } catch {
    return;
  }
}

function Linked({ text }: { text: string }) {
  return linkify(text).map((s, i) =>
    s.href ? (
      <a key={i} href={s.href} target="_blank" rel="noopener noreferrer">
        {s.text}
      </a>
    ) : (
      s.text
    ),
  );
}
