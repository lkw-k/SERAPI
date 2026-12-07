import { readJson } from "@/lib/body";
import { sql } from "@/lib/db";
import { unseal } from "@/lib/key-vault";
import { revealLimit } from "@/lib/login-limit";
import { jsonError, requireApiUser } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 비밀번호로 키 다시 보기 (spec §4.1). 내 활성 키만, 키마다 대입 횟수 제한 */
export async function POST(req: Request, ctx: RouteContext<"/api/keys/[id]/reveal">) {
  const u = await requireApiUser();
  if (u instanceof Response) return u;
  // 다른 사이트의 폼 전송 차단 (폼은 application/json을 보낼 수 없다)
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(415, "Content-Type은 application/json이어야 합니다");
  }
  const { id } = await ctx.params;
  if (!UUID.test(id)) return jsonError(404, "키를 찾을 수 없습니다");
  const body = await readJson(req, 1024);
  if (body === "too_large") return jsonError(413, "요청 본문이 너무 큽니다");
  if (typeof body.password !== "string" || !body.password) return jsonError(400, "비밀번호를 입력하세요");

  const [row] = await sql<{ key_enc: Buffer | null }[]>`
    SELECT key_enc FROM api_keys WHERE id = ${id} AND user_id = ${u.id} AND revoked_at IS NULL`;
  if (!row) return jsonError(404, "키를 찾을 수 없습니다");
  if (!row.key_enc) return jsonError(409, "비밀번호를 정하지 않은 키입니다. 재발급하면서 비밀번호를 정하세요");
  if (!revealLimit.under(id)) return jsonError(429, "비밀번호를 여러 번 틀렸습니다. 잠시 뒤에 다시 시도하세요");

  const key = await unseal(row.key_enc, body.password);
  if (!key) {
    revealLimit.fail(id);
    return jsonError(403, "비밀번호가 틀렸습니다");
  }
  return Response.json({ key }, { headers: { "Cache-Control": "no-store" } });
}
