import { listKeys, sql, type KeyRow } from "@/lib/db";
import { generateKey, hashKey } from "@/lib/keys";
import { jsonError, requireApiUser } from "@/lib/session";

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
  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const len = [...name].length; // DB char_length와 같게 코드 포인트로 센다
  if (len < 1 || len > 50) return jsonError(400, "키 이름은 1~50자여야 합니다");

  const max = Number(process.env.MAX_KEYS_PER_USER) || 3;
  const key = generateKey();
  const row = await sql.begin(async (tx) => {
    // 같은 사용자의 동시 발급을 직렬화해 개수 제한을 지킨다 (spec §6)
    await tx`SELECT id FROM users WHERE id = ${u.id} FOR UPDATE`;
    const [{ count }] = await tx<{ count: number }[]>`
      SELECT count(*)::int AS count FROM api_keys WHERE user_id = ${u.id} AND revoked_at IS NULL`;
    if (count >= max) return null;
    const [r] = await tx<Omit<KeyRow, "last_used_at">[]>`
      INSERT INTO api_keys (user_id, name, prefix, key_hash)
      VALUES (${u.id}, ${name}, ${key.slice(0, 8)}, ${hashKey(key)})
      RETURNING id, name, prefix, created_at`;
    return r;
  });
  if (!row) return jsonError(409, `키는 최대 ${max}개까지 발급할 수 있습니다`);
  // 원문은 이 응답에서만
  return Response.json({ ...row, key }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
