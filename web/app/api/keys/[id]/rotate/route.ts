import { sql, type KeyRow } from "@/lib/db";
import { generateKey, hashKey } from "@/lib/keys";
import { readJson } from "@/lib/body";
import { passwordError, seal } from "@/lib/key-vault";
import { jsonError, requireApiUser } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 키 재발급: 예전 키 폐기 + 같은 이름으로 새 키 (spec §6). 원문은 다시 보여줄 수 없어서 이 방식으로 해결 */
export async function POST(req: Request, ctx: RouteContext<"/api/keys/[id]/rotate">) {
  const u = await requireApiUser();
  if (u instanceof Response) return u;
  // 다른 사이트의 폼 전송으로 키가 바뀌지 않게 (폼은 application/json을 보낼 수 없다)
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(415, "Content-Type은 application/json이어야 합니다");
  }
  const { id } = await ctx.params;
  if (!UUID.test(id)) return jsonError(404, "키를 찾을 수 없습니다");
  const body = await readJson(req, 1024);
  if (body === "too_large") return jsonError(413, "요청 본문이 너무 큽니다");
  // 새 키에도 비밀번호(선택)를 정할 수 있다 (spec §4.1)
  const password = body.password === "" || body.password == null ? null : body.password;
  if (password !== null) {
    const bad = passwordError(password);
    if (bad) return jsonError(400, bad);
  }
  const key = generateKey();
  const enc = password === null ? null : await seal(key, password as string);
  const row = await sql.begin(async (tx) => {
    const [old] = await tx<{ name: string }[]>`
      UPDATE api_keys SET revoked_at = now(), key_enc = NULL
      WHERE id = ${id} AND user_id = ${u.id} AND revoked_at IS NULL
      RETURNING name`;
    if (!old) return null;
    const [r] = await tx<Omit<KeyRow, "last_used_at" | "disabled_at" | "recoverable">[]>`
      INSERT INTO api_keys (user_id, name, prefix, key_hash, key_enc)
      VALUES (${u.id}, ${old.name}, ${key.slice(0, 8)}, ${hashKey(key)}, ${enc})
      RETURNING id, name, prefix, created_at`;
    return r;
  });
  if (!row) return jsonError(404, "키를 찾을 수 없습니다");
  return Response.json({ ...row, key }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
