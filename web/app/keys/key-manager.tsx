"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BASE } from "@/lib/base";
import { embedSnippets, keyClipboard, snippets } from "@/lib/snippets";
import { KEY_STORE } from "../chat/chat";
import { Check, Copy, KeyRound, Lock, Plus, Shield, Trash, X } from "../_ui/icons";

type Key = { id: string; name: string; prefix: string; created: string; lastUsed: string; enabled: boolean; recoverable: boolean };
type Lang = keyof ReturnType<typeof snippets>;

/** open 값에 맞춰 네이티브 <dialog>를 연다 (Esc·포커스 가두기는 브라우저가 처리) */
function Modal({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (open && !d?.open) d?.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="modal" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      {open && children}
    </dialog>
  );
}

export default function KeyManager({ keys }: { keys: Key[] }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [issued, setIssued] = useState<{ name: string; key: string; again?: boolean; recoverable?: boolean } | null>(null);
  const [revealing, setRevealing] = useState<Key | null>(null);
  const [revealPw, setRevealPw] = useState("");
  const [rotatePw, setRotatePw] = useState("");
  const [revoking, setRevoking] = useState<Key | null>(null);
  const [rotating, setRotating] = useState<Key | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [lang, setLang] = useState<Lang>("cURL");
  const [embed, setEmbed] = useState(false);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const seq = useRef(0); // 같은 문구가 연달아 와도 토스트 애니메이션을 다시 돌리기 위한 key
  const notify = (text: string) => setToast({ id: ++seq.current, text });
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  /** 실패·JSON 아닌 응답(프록시 502 HTML 등)에도 버튼이 잠기지 않게 한 곳에서 처리 */
  async function call(url: string, init: RequestInit): Promise<{ key?: string } | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, init);
      const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? `요청에 실패했습니다 (${res.status})`);
        return null;
      }
      return data;
    } catch {
      setError("서버에 연결할 수 없습니다");
      return null;
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  function openCreate() {
    setName("");
    setPassword("");
    setPassword2("");
    setIssued(null);
    setError(null);
    setCreating(true);
  }

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    const data = await call(`${BASE}/api/keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, password }),
    });
    if (!data?.key) return;
    setIssued({ name: name.trim(), key: data.key, recoverable: !!password });
    sessionStorage.setItem(KEY_STORE, data.key); // 채팅 화면에서 바로 쓰도록 (탭을 닫으면 사라짐)
    notify("새 API 키가 발급되었습니다");
  }

  async function revoke() {
    if (!revoking) return;
    const ok = await call(`${BASE}/api/keys/${revoking.id}`, { method: "DELETE" });
    if (!ok) return;
    setRevoking(null);
    notify(`"${revoking.name}" 키를 폐기했습니다`);
  }

  async function rotate() {
    if (!rotating) return;
    const data = await call(`${BASE}/api/keys/${rotating.id}/rotate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: rotatePw }),
    });
    const recoverable = !!rotatePw;
    setRotatePw("");
    if (!data?.key) return;
    setRotating(null);
    setIssued({ name: rotating.name, key: data.key, recoverable });
    sessionStorage.setItem(KEY_STORE, data.key);
    setCreating(true);
    notify(`"${rotating.name}" 키를 재발급했습니다`);
  }

  async function reveal(e: React.FormEvent) {
    e.preventDefault();
    if (!revealing) return;
    const data = await call(`${BASE}/api/keys/${revealing.id}/reveal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: revealPw }),
    });
    if (!data?.key) return;
    setRevealPw("");
    setRevealing(null);
    setIssued({ name: revealing.name, key: data.key, again: true, recoverable: true });
    sessionStorage.setItem(KEY_STORE, data.key);
    setCreating(true);
  }

  async function toggle(k: Key) {
    const ok = await call(`${BASE}/api/keys/${k.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !k.enabled }),
    });
    if (ok) notify(`"${k.name}" 키를 ${k.enabled ? "껐습니다" : "켰습니다"} (1분 안에 반영)`);
  }

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(done);
    } catch {
      setError("복사하지 못했습니다. 직접 선택해 복사하세요.");
    }
  }

  const q = query.trim().toLowerCase();
  const shown = q ? keys.filter((k) => k.name.toLowerCase().includes(q) || k.prefix.includes(q)) : keys;
  const code = (embed ? embedSnippets : snippets)(issued?.key)[lang];

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>API 키 발급 및 관리</h1>
          <p>학교 서버 Gemma 4 모델과 Qwen3 임베딩 모델을 호출할 키를 만들고 코드에 연결하세요.</p>
        </div>
        <button className="btn btn-primary" onClick={openCreate}>
          <Plus />새 API 키 만들기
        </button>
      </div>

      <div className="notice">
        <span className="notice-icon">
          <Shield />
        </span>
        <p>
          <strong>보안 안내:</strong> 키는 비밀번호처럼 다루세요. 서버 환경변수(
          <code className="chip">SERAPI_API_KEY</code>)에 넣어 쓰고, 브라우저 코드나 공개 GitHub 저장소에 올리지
          마세요. 새어 나갔다면 바로 폐기하세요.
        </p>
      </div>

      {error && !creating && !revoking && !rotating && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <section className="card" aria-labelledby="keys-title">
        <div className="card-head">
          <h2 id="keys-title">
            발급된 API 키 <span className="count">{keys.length}</span>
          </h2>
          {keys.length > 0 && (
            <input
              className="input search"
              type="search"
              placeholder="키 이름 검색"
              aria-label="키 이름 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
        </div>
        {shown.length === 0 ? (
          <div className="empty">
            <span className="empty-icon">
              <KeyRound size={22} />
            </span>
            <h3>{keys.length === 0 ? "아직 발급한 키가 없습니다" : "검색 결과가 없습니다"}</h3>
            {keys.length === 0 && (
              <>
                <p>키를 만들면 바로 API를 호출할 수 있습니다.</p>
                <button className="btn btn-primary" onClick={openCreate}>
                  <Plus />새 API 키 만들기
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>키 이름</th>
                  <th>API 키</th>
                  <th>생성일</th>
                  <th>마지막 사용</th>
                  <th>사용</th>
                  <th className="end">
                    <span className="sr-only">관리</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((k) => (
                  <tr key={k.id} className={k.enabled ? undefined : "off"}>
                    <td>
                      <strong>{k.name}</strong>
                    </td>
                    <td>
                      <code className="key-chip">{k.prefix}••••••••</code>
                    </td>
                    <td className="small">{k.created}</td>
                    <td className="small">{k.lastUsed}</td>
                    <td>
                      <label className="switch">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={k.enabled}
                          onChange={() => toggle(k)}
                          disabled={busy}
                          aria-label={`${k.name} ${k.enabled ? "끄기" : "켜기"}`}
                        />
                        <span aria-hidden="true" />
                        {k.enabled ? "켜짐" : "꺼짐"}
                      </label>
                    </td>
                    <td className="end nowrap">
                      {k.recoverable && (
                        <>
                          <button
                            className="btn btn-soft btn-sm"
                            onClick={() => {
                              setError(null);
                              setRevealPw("");
                              setRevealing(k);
                            }}
                            disabled={busy}
                            aria-label={`${k.name} 비밀번호로 다시 복사`}
                          >
                            <Copy size={13} /> 복사
                          </button>{" "}
                        </>
                      )}
                      <button
                        className="btn btn-soft btn-sm"
                        onClick={() => {
                          setError(null);
                          setRotatePw("");
                          setRotating(k);
                        }}
                        disabled={busy}
                        aria-label={`${k.name} 재발급`}
                      >
                        재발급
                      </button>{" "}
                      <button
                        className="icon-btn"
                        onClick={() => {
                          setError(null);
                          setRevoking(k);
                        }}
                        disabled={busy}
                        aria-label={`${k.name} 폐기`}
                        title="폐기"
                      >
                        <Trash />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="code-card" aria-labelledby="qs-title">
        <div className="code-card-head">
          <div>
            <h2 id="qs-title">빠른 시작</h2>
            <p>
              {issued
                ? `방금 발급한 "${issued.name}" 키가 코드에 들어가 있습니다. 새로고침하면 사라집니다.`
                : "OpenAI SDK에서 base_url과 키만 바꾸면 됩니다."}
            </p>
          </div>
          <div className="code-tools">
            <div className="seg" role="group" aria-label="모델">
              {(["채팅", "임베딩"] as const).map((m, i) => (
                <button key={m} aria-pressed={embed === (i === 1)} onClick={() => setEmbed(i === 1)}>
                  {m}
                </button>
              ))}
            </div>
            <div className="seg" role="group" aria-label="언어">
              {(Object.keys(snippets()) as Lang[]).map((l) => (
                <button key={l} aria-pressed={l === lang} onClick={() => setLang(l)}>
                  {l}
                </button>
              ))}
            </div>
            <button className="btn code-copy" onClick={() => copy(code, "예제 코드를 복사했습니다")}>
              <Copy size={14} />
              코드 복사
            </button>
          </div>
        </div>
        <pre>{code}</pre>
      </section>

      <Modal open={creating} onClose={() => setCreating(false)}>
        {issued ? (
          <div className="modal-center">
            <div className="result-icon ok">
              <Check size={24} />
            </div>
            <h2>{issued.again ? "API 키를 다시 불러왔습니다" : "API 키가 생성되었습니다"}</h2>
            <p>
              {issued.recoverable
                ? "복사해 두세요. 이 키는 목록의 복사 버튼에서 비밀번호로 다시 볼 수 있습니다."
                : "이 창을 닫으면 키를 다시 볼 수 없습니다. 지금 복사해 두세요. 잃어버리면 목록에서 재발급하면 됩니다."}
            </p>
            <div className="key-box">
              <code>{issued.key}</code>
              <button
                className="btn btn-soft"
                onClick={() => copy(keyClipboard(issued.name, issued.key), "키 이름과 키를 함께 복사했습니다")}
              >
                <Copy size={14} />
                복사
              </button>
            </div>
            <p className="warn">
              복사하면 키 이름이 주석으로 같이 들어갑니다. <code>.env</code> 파일에 그대로 붙여 넣으세요.
              <br />
              <code># SERAPI 키 이름: {issued.name}</code>
            </p>
            <div className="row-actions">
              <Link href="/chat" className="btn btn-primary">
                채팅에서 써 보기
              </Link>
              <button className="btn btn-dark" onClick={() => setCreating(false)}>
                완료
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="modal-head">
              <span className="modal-icon">
                <KeyRound size={18} />
              </span>
              <h2>새 API 키 만들기</h2>
              <button className="icon-btn" onClick={() => setCreating(false)} aria-label="닫기">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={issue}>
              <div className="field">
                <label htmlFor="key-name">키 이름</label>
                <input
                  id="key-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={50}
                  placeholder="예: 졸업작품 챗봇"
                  required
                  autoFocus
                />
              </div>
              <PasswordFields value={password} onChange={setPassword} confirm={password2} onConfirm={setPassword2} />
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <div className="modal-actions">
                <button type="button" className="btn btn-soft" onClick={() => setCreating(false)}>
                  취소
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy || !name.trim() || password !== password2}>
                  키 만들기
                </button>
              </div>
            </form>
          </>
        )}
      </Modal>

      <Modal open={!!revoking} onClose={() => setRevoking(null)}>
        {revoking && (
          <div className="modal-center">
            <div className="result-icon bad">
              <Trash size={22} />
            </div>
            <h2>API 키를 폐기할까요?</h2>
            <p>
              <strong>&quot;{revoking.name}&quot;</strong> 키를 쓰는 코드는 1분 안에 동작을 멈춥니다. 되돌릴 수
              없습니다.
            </p>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="row-actions">
              <button className="btn btn-soft" onClick={() => setRevoking(null)}>
                취소
              </button>
              <button className="btn btn-danger" onClick={revoke} disabled={busy}>
                폐기
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!rotating} onClose={() => setRotating(null)}>
        {rotating && (
          <div className="modal-center">
            <div className="result-icon ok">
              <KeyRound size={22} />
            </div>
            <h2>키를 재발급할까요?</h2>
            <p>
              <strong>&quot;{rotating.name}&quot;</strong> 이름으로 새 키를 만들고 지금 키는 폐기합니다. 지금 키를 쓰는
              코드는 1분 안에 멈추니 새 키로 바꿔 주세요.
            </p>
            <div className="field left">
              <label htmlFor="rotate-pw">새 키 비밀번호 (선택)</label>
              <input
                id="rotate-pw"
                className="input"
                type="password"
                value={rotatePw}
                onChange={(e) => setRotatePw(e.target.value)}
                maxLength={128}
                autoComplete="new-password"
                placeholder="정하면 나중에 다시 복사할 수 있어요"
              />
            </div>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="row-actions">
              <button className="btn btn-soft" onClick={() => setRotating(null)}>
                취소
              </button>
              <button className="btn btn-primary" onClick={rotate} disabled={busy}>
                재발급
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!revealing} onClose={() => setRevealing(null)}>
        {revealing && (
          <>
            <div className="modal-head">
              <span className="modal-icon">
                <Lock size={18} />
              </span>
              <h2>키 다시 복사</h2>
              <button className="icon-btn" onClick={() => setRevealing(null)} aria-label="닫기">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={reveal}>
              <div className="field">
                <label htmlFor="reveal-pw">&quot;{revealing.name}&quot; 키 비밀번호</label>
                <input
                  id="reveal-pw"
                  className="input"
                  type="password"
                  value={revealPw}
                  onChange={(e) => setRevealPw(e.target.value)}
                  maxLength={128}
                  autoComplete="current-password"
                  required
                  autoFocus
                />
                <p className="hint">비밀번호를 잊었으면 재발급하세요. 5번 틀리면 15분 동안 잠깁니다.</p>
              </div>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <div className="modal-actions">
                <button type="button" className="btn btn-soft" onClick={() => setRevealing(null)}>
                  취소
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy || !revealPw}>
                  키 보기
                </button>
              </div>
            </form>
          </>
        )}
      </Modal>

      {toast && (
        <div key={toast.id} className="toast" role="status">
          {toast.text}
        </div>
      )}
    </main>
  );
}

/** 키 비밀번호(선택) + 확인 — 정하면 나중에 목록에서 다시 복사할 수 있다 (spec §4.1) */
function PasswordFields(p: { value: string; onChange: (v: string) => void; confirm: string; onConfirm: (v: string) => void }) {
  return (
    <>
      <div className="field">
        <label htmlFor="key-pw">키 비밀번호 (선택)</label>
        <input
          id="key-pw"
          className="input"
          type="password"
          value={p.value}
          onChange={(e) => p.onChange(e.target.value)}
          maxLength={128}
          autoComplete="new-password"
          placeholder="8자 이상 — 정하면 나중에 다시 복사할 수 있어요"
        />
      </div>
      {p.value && (
        <div className="field">
          <label htmlFor="key-pw2">비밀번호 확인</label>
          <input
            id="key-pw2"
            className="input"
            type="password"
            value={p.confirm}
            onChange={(e) => p.onConfirm(e.target.value)}
            maxLength={128}
            autoComplete="new-password"
          />
          {p.confirm && p.confirm !== p.value && <p className="hint error">비밀번호가 서로 다릅니다</p>}
        </div>
      )}
    </>
  );
}
