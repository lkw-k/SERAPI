import { sql } from "@/lib/db";
import { jsonError, requireApiUser } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(_req: Request, ctx: RouteContext<"/api/keys/[id]">) {
  const u = await requireApiUser();
  if (u instanceof Response) return u;
  const { id } = await ctx.params;
  // 남의 키·없는 키·이미 폐기된 키 모두 404 → 존재 여부를 드러내지 않는다
  if (!UUID.test(id)) return jsonError(404, "키를 찾을 수 없습니다");
  const r = await sql`
    UPDATE api_keys SET revoked_at = now()
    WHERE id = ${id} AND user_id = ${u.id} AND revoked_at IS NULL`;
  if (r.count === 0) return jsonError(404, "키를 찾을 수 없습니다");
  return new Response(null, { status: 204 });
}
