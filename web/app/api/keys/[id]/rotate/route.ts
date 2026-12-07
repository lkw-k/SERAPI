import { sql, type KeyRow } from "@/lib/db";
import { generateKey, hashKey } from "@/lib/keys";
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
  const key = generateKey();
  const row = await sql.begin(async (tx) => {
    const [old] = await tx<{ name: string }[]>`
      UPDATE api_keys SET revoked_at = now()
      WHERE id = ${id} AND user_id = ${u.id} AND revoked_at IS NULL
      RETURNING name`;
    if (!old) return null;
    const [r] = await tx<Omit<KeyRow, "last_used_at" | "disabled_at">[]>`
      INSERT INTO api_keys (user_id, name, prefix, key_hash)
      VALUES (${u.id}, ${old.name}, ${key.slice(0, 8)}, ${hashKey(key)})
      RETURNING id, name, prefix, created_at`;
    return r;
  });
  if (!row) return jsonError(404, "키를 찾을 수 없습니다");
  return Response.json({ ...row, key }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
