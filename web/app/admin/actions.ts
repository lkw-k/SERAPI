"use server";

import { redirect } from "next/navigation";
import { checkPassword, clearAdminSession, setAdminSession } from "@/lib/admin";

export async function login(form: FormData) {
  const password = form.get("password");
  if (typeof password !== "string" || !checkPassword(password)) {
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
