import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { BASE } from "./base";
import { adminLimit, issuedAfterRevoke, revokeSessions } from "./login-limit";

// /admin은 비밀번호(ADMIN_PASSWORD) 하나로 들어간다 (spec §7). 세션은 서명한 만료 시각 쿠키
const COOKIE = "serapi_admin";
const TTL_MS = 12 * 60 * 60 * 1000;

const sign = (exp: string) =>
  createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`admin:${exp}`).digest("hex");

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest();

export const adminEnabled = () => Boolean(process.env.ADMIN_PASSWORD && process.env.AUTH_SECRET);

/** 길이가 달라도 시간이 일정하도록 해시끼리 비교 */
export function checkPassword(input: string): boolean {
  const pw = process.env.ADMIN_PASSWORD;
  return Boolean(pw) && timingSafeEqual(sha(input), sha(pw as string));
}

/** 잠겨 있으면 맞는 비밀번호도 false (spec §7) */
export function tryLogin(input: string): boolean {
  if (!adminLimit.under("admin")) return false;
  if (checkPassword(input)) return true;
  adminLimit.fail("admin");
  return false;
}

export async function isAdmin(): Promise<boolean> {
  if (!adminEnabled()) return false;
  const [exp, sig] = (await cookies()).get(COOKIE)?.value.split(".") ?? [];
  if (!exp || !sig || Number(exp) < Date.now() || !issuedAfterRevoke(Number(exp) - TTL_MS)) return false;
  return timingSafeEqual(sha(sig), sha(sign(exp)));
}

export async function setAdminSession() {
  const exp = String(Date.now() + TTL_MS);
  (await cookies()).set(COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.AUTH_URL?.startsWith("https://") ?? false,
    path: `${BASE}/admin`,
    maxAge: TTL_MS / 1000,
  });
}

export async function clearAdminSession() {
  revokeSessions();
  (await cookies()).delete({ name: COOKIE, path: `${BASE}/admin` });
}
