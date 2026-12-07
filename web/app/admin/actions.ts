"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { clearAdminSession, isAdmin, setAdminSession, tryLogin } from "@/lib/admin";
import { sql } from "@/lib/db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 서버 액션은 누구나 POST할 수 있으니 매번 관리자 쿠키를 확인한다 */
async function adminUserId(form: FormData): Promise<string> {
  if (!(await isAdmin())) redirect("/admin");
  const id = form.get("id");
  if (typeof id !== "string" || !UUID.test(id)) redirect("/admin");
  return id;
}

export async function login(form: FormData) {
  const password = form.get("password");
  if (typeof password !== "string" || !tryLogin(password)) {
    await new Promise((r) => setTimeout(r, 1000)); // 비밀번호 대입 속도를 늦춘다
    redirect("/admin?error=1");
  }
  await setAdminSession();
  redirect("/admin");
}

export async function logout() {
  await clearAdminSession();
  redirect("/admin");
}

/** 차단·차단 해제 (spec §7) */
export async function setBlocked(form: FormData) {
  const id = await adminUserId(form);
  const blocked = form.get("blocked") === "true";
  await sql`UPDATE users SET is_blocked = ${blocked} WHERE id = ${id}`;
  revalidatePath("/admin");
}

/** 계정 삭제 — 키·사용 기록도 함께 지워진다 (ON DELETE CASCADE, 되돌릴 수 없음) */
export async function deleteUser(form: FormData) {
  const id = await adminUserId(form);
  await sql`DELETE FROM users WHERE id = ${id}`;
  revalidatePath("/admin");
}
