import { listKeys, sql, type KeyRow } from "@/lib/db";
import { generateKey, hashKey } from "@/lib/keys";
import { readLimited } from "@/lib/body";
import { passwordError, seal } from "@/lib/key-vault";
import { jsonError, requireApiUser } from "@/lib/session";

// 이름 50자 + 비밀번호 128자면 충분 — 무제한으로 읽으면 요청 하나로 Node 힙이 터진다
const MAX_BODY_BYTES = 1024;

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
  let body: { name?: unknown; password?: unknown } | null = null;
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

  // 비밀번호(선택)를 정하면 그 비밀번호로 암호화한 사본을 저장 → 나중에 다시 복사 (spec §4.1)
  const password = body?.password === "" || body?.password == null ? null : body.password;
  if (password !== null) {
    const bad = passwordError(password);
    if (bad) return jsonError(400, bad);
  }

  const max = Number(process.env.MAX_KEYS_PER_USER) || 3;
  const key = generateKey();
  const enc = password === null ? null : await seal(key, password as string);
  const row = await sql.begin(async (tx) => {
    // 같은 사용자의 동시 발급을 직렬화해 개수 제한을 지킨다 (spec §6)
    await tx`SELECT id FROM users WHERE id = ${u.id} FOR UPDATE`;
    const [{ count }] = await tx<{ count: number }[]>`
      SELECT count(*)::int AS count FROM api_keys WHERE user_id = ${u.id} AND revoked_at IS NULL`;
    if (count >= max) return null;
    const [r] = await tx<Omit<KeyRow, "last_used_at" | "disabled_at" | "recoverable">[]>`
      INSERT INTO api_keys (user_id, name, prefix, key_hash, key_enc)
      VALUES (${u.id}, ${name}, ${key.slice(0, 8)}, ${hashKey(key)}, ${enc})
      RETURNING id, name, prefix, created_at`;
    return r;
  });
  if (!row) return jsonError(409, `키는 최대 ${max}개까지 발급할 수 있습니다`);
  // 원문은 이 응답에서만
  return Response.json({ ...row, key }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
