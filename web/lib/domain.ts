type GithubEmail = { email?: unknown; verified?: unknown };

/** GitHub가 인증한 이메일 중 허용 도메인 것을 소문자로 반환, 없으면 null (spec §3) */
export function schoolEmail(emails: unknown, domain: string): string | null {
  if (!Array.isArray(emails)) return null;
  for (const e of emails as GithubEmail[]) {
    if (e?.verified !== true || typeof e.email !== "string") continue;
    const email = e.email.toLowerCase();
    if (email.endsWith("@" + domain)) return email;
  }
  return null;
}

/** 로그인 직후 access token으로 GitHub 이메일 목록을 받아 학교 이메일을 찾는다 */
export async function fetchSchoolEmail(accessToken: string | undefined, domain: string) {
  if (!accessToken) return null;
  const res = await fetch("https://api.github.com/user/emails", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "serapi",
    },
    cache: "no-store",
  });
  return res.ok ? schoolEmail(await res.json(), domain) : null;
}
