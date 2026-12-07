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
    UPDATE api_keys SET revoked_at = now(), key_enc = NULL
    WHERE id = ${id} AND user_id = ${u.id} AND revoked_at IS NULL`;
  if (r.count === 0) return jsonError(404, "키를 찾을 수 없습니다");
  return new Response(null, { status: 204 });
}

/** 키 끄기/켜기 (spec §6). 꺼도 키는 그대로라 다시 켜면 같은 키를 쓴다 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/keys/[id]">) {
  const u = await requireApiUser();
  if (u instanceof Response) return u;
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(415, "Content-Type은 application/json이어야 합니다");
  }
  const { id } = await ctx.params;
  if (!UUID.test(id)) return jsonError(404, "키를 찾을 수 없습니다");
  const raw = await req.text();
  if (raw.length > 1024) return jsonError(413, "요청 본문이 너무 큽니다");
  let body: { enabled?: unknown } | null = null;
  try {
    body = JSON.parse(raw);
  } catch {}
  if (typeof body?.enabled !== "boolean") return jsonError(400, "enabled는 true 또는 false여야 합니다");
  const enabled = body.enabled;
  const r = await sql`
    UPDATE api_keys SET disabled_at = CASE WHEN ${enabled} THEN NULL ELSE coalesce(disabled_at, now()) END
    WHERE id = ${id} AND user_id = ${u.id} AND revoked_at IS NULL`;
  if (r.count === 0) return jsonError(404, "키를 찾을 수 없습니다");
  return Response.json({ id, enabled });
}
