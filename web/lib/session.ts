import { auth } from "@/auth";
import { sql } from "./db";

export type User = { id: string; is_blocked: boolean };

/** 세션의 이메일로 users 조회 — 차단 여부를 매 요청 확인하려고 DB에서 읽는다 (spec §3) */
export async function currentUser(): Promise<User | null> {
  const email = (await auth())?.user?.email?.toLowerCase();
  if (!email) return null;
  const [u] = await sql<User[]>`SELECT id, is_blocked FROM users WHERE email = ${email}`;
  return u ?? null;
}

export const jsonError = (status: number, error: string) => Response.json({ error }, { status });

/** API용: 세션 없음 401, 차단 403 (spec §6) */
export async function requireApiUser(): Promise<User | Response> {
  const u = await currentUser();
  if (!u) return jsonError(401, "로그인이 필요합니다");
  if (u.is_blocked) return jsonError(403, "차단된 계정입니다");
  return u;
}
