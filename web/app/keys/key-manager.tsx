"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Key = { id: string; name: string; prefix: string; created: string; lastUsed: string };

export default function KeyManager({ keys }: { keys: Key[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [issued, setIssued] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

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

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    const data = await call("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!data?.key) return;
    setIssued(data.key);
    setCopied(false);
    setName("");
  }

  async function revoke(k: Key) {
    if (!confirm(`"${k.name}" 키를 폐기할까요? 이 키를 쓰는 코드는 1분 안에 동작을 멈춥니다.`)) return;
    await call(`/api/keys/${k.id}`, { method: "DELETE" });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError("복사하지 못했습니다. 키를 직접 선택해 복사하세요.");
    }
  }

  return (
    <>
      {issued && (
        <section role="status">
          <p>
            <strong>이 키는 지금만 보입니다.</strong> 안전한 곳에 복사해 두세요.
          </p>
          <pre>{issued}</pre>
          <button onClick={() => copy(issued)}>{copied ? "복사됨" : "복사"}</button>{" "}
          <button onClick={() => setIssued(null)}>닫기</button>
        </section>
      )}

      <form onSubmit={issue}>
        <label>
          새 키 이름{" "}
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} required />
        </label>{" "}
        <button type="submit" disabled={busy}>
          발급
        </button>
      </form>
      {error && <p role="alert">{error}</p>}

      {keys.length === 0 ? (
        <p>발급한 키가 없습니다.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>이름</th>
              <th>접두사</th>
              <th>생성</th>
              <th>마지막 사용</th>
              <th>
                <span className="sr-only">작업</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id}>
                <td>{k.name}</td>
                <td>
                  <code>{k.prefix}…</code>
                </td>
                <td>{k.created}</td>
                <td>{k.lastUsed}</td>
                <td>
                  <button onClick={() => revoke(k)} disabled={busy} aria-label={`${k.name} 폐기`}>
                    폐기
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
