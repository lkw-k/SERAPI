import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { sql } from "@/lib/db";
import { BASE } from "@/lib/base";
import { fetchSchoolEmail } from "@/lib/domain";

const domain = process.env.ALLOWED_DOMAIN || "gsm.hs.kr";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [GitHub],
  session: { strategy: "jwt" },
  callbacks: {
    async signIn({ account, profile }) {
      // GitHub가 인증한 학교 이메일이 있어야 통과. 공개 프로필 이메일은 믿지 않는다 (spec §3)
      const email = await fetchSchoolEmail(account?.access_token, domain);
      if (!email) return `${BASE}/denied?reason=email`;
      const name = (profile?.name as string | null) ?? (profile?.login as string | undefined) ?? null;
      const [u] = await sql<{ is_blocked: boolean }[]>`
        INSERT INTO users (email, name, image, last_login_at)
        VALUES (${email}, ${name}, ${(profile?.avatar_url as string) ?? null}, now())
        ON CONFLICT (email) DO UPDATE
          SET name = EXCLUDED.name, image = EXCLUDED.image, last_login_at = now()
        RETURNING is_blocked`;
      return u.is_blocked ? `${BASE}/denied?reason=blocked` : true;
    },
    async jwt({ token, account }) {
      // 로그인 때만 account가 있다: 세션의 이메일을 GitHub 기본 이메일 대신 학교 이메일로
      if (account) token.email = await fetchSchoolEmail(account.access_token, domain);
      return token;
    },
  },
});
