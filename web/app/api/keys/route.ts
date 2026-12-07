import { listKeys, sql, type KeyRow } from "@/lib/db";
import { generateKey, hashKey } from "@/lib/keys";
import { jsonError, requireApiUser } from "@/lib/session";

// 이름 50자면 충분 — 무제한으로 읽으면 요청 하나로 Node 힙이 터진다
const MAX_BODY_BYTES = 1024;

/** 본문을 max 바이트까지만 읽는다. 넘으면 null (Content-Length 없는 chunked 전송 대비) */
async function readLimited(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get("content-length")) > max) return null;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function GET() {
  const u = await requireApiUser();
  if (u instanceof Response) return u;
  return Response.json(await listKeys(u.id));
}

export async function POST(req: Request) {
  const u = await requireApiUser();
  if (u instanceof Response) return u;

  // form POST(text/plain)로 같은 사이트에서 발급시키는 CSRF 방지 — JSON은 preflight가 필요하다 (spec §6)
  if (!req.headers.get("content-type")?.startsWith("application/json")) {
    return jsonError(415, "Content-Type은 application/json이어야 합니다");
  }
  const raw = await readLimited(req, MAX_BODY_BYTES);
  if (raw === null) return jsonError(413, "요청 본문이 너무 큽니다");
  let body: { name?: unknown } | null = null;
  try {
    body = JSON.parse(raw);
  } catch {}
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const len = [...name].length; // DB char_length와 같게 코드 포인트로 센다
  if (len < 1 || len > 50) return jsonError(400, "키 이름은 1~50자여야 합니다");
  // 제어문자(NUL은 Postgres 오류)·짝 없는 서로게이트 거부
  if (/[\u0000-\u001f\u007f]/.test(name) || !name.isWellFormed()) {
    return jsonError(400, "키 이름에 쓸 수 없는 문자가 있습니다");
  }

  const max = Number(process.env.MAX_KEYS_PER_USER) || 3;
  const key = generateKey();
  const row = await sql.begin(async (tx) => {
    // 같은 사용자의 동시 발급을 직렬화해 개수 제한을 지킨다 (spec §6)
    await tx`SELECT id FROM users WHERE id = ${u.id} FOR UPDATE`;
    const [{ count }] = await tx<{ count: number }[]>`
      SELECT count(*)::int AS count FROM api_keys WHERE user_id = ${u.id} AND revoked_at IS NULL`;
    if (count >= max) return null;
    const [r] = await tx<Omit<KeyRow, "last_used_at" | "disabled_at">[]>`
      INSERT INTO api_keys (user_id, name, prefix, key_hash)
      VALUES (${u.id}, ${name}, ${key.slice(0, 8)}, ${hashKey(key)})
      RETURNING id, name, prefix, created_at`;
    return r;
  });
  if (!row) return jsonError(409, `키는 최대 ${max}개까지 발급할 수 있습니다`);
  // 원문은 이 응답에서만
  return Response.json({ ...row, key }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
