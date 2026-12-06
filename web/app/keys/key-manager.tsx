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

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setError(data.error);
    setIssued(data.key);
    setCopied(false);
    setName("");
    router.refresh();
  }

  async function revoke(k: Key) {
    if (!confirm(`"${k.name}" 키를 폐기할까요? 이 키를 쓰는 코드는 1분 안에 동작을 멈춥니다.`)) return;
    const res = await fetch(`/api/keys/${k.id}`, { method: "DELETE" });
    if (!res.ok) setError((await res.json()).error);
    router.refresh();
  }

  return (
    <>
      {issued && (
        <section role="status">
          <p>
            <strong>이 키는 지금만 보입니다.</strong> 안전한 곳에 복사해 두세요.
          </p>
          <pre>{issued}</pre>
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(issued);
              setCopied(true);
            }}
          >
            {copied ? "복사됨" : "복사"}
          </button>{" "}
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
              <th />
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
                  <button onClick={() => revoke(k)}>폐기</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
