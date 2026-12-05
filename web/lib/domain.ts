type GoogleProfile = { hd?: unknown; email_verified?: unknown; email?: unknown } | undefined;

/** 허용 도메인 계정이면 소문자 이메일, 아니면 null. hd 파라미터는 힌트일 뿐이라 서버에서 다시 검증한다 (spec §3) */
export function allowedEmail(p: GoogleProfile, domain: string): string | null {
  if (!p || p.hd !== domain || p.email_verified !== true || typeof p.email !== "string") return null;
  const email = p.email.toLowerCase();
  return email.endsWith("@" + domain) ? email : null;
}
