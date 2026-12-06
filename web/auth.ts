import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { sql } from "@/lib/db";
import { allowedEmail } from "@/lib/domain";

const domain = process.env.ALLOWED_DOMAIN || "gsm.hs.kr";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google({ authorization: { params: { hd: domain, prompt: "select_account" } } })],
  session: { strategy: "jwt" },
  callbacks: {
    async signIn({ profile }) {
      const email = allowedEmail(profile, domain);
      if (!email) return "/denied";
      const [u] = await sql<{ is_blocked: boolean }[]>`
        INSERT INTO users (email, name, image, last_login_at)
        VALUES (${email}, ${profile?.name ?? null}, ${(profile?.picture as string) ?? null}, now())
        ON CONFLICT (email) DO UPDATE
          SET name = EXCLUDED.name, image = EXCLUDED.image, last_login_at = now()
        RETURNING is_blocked`;
      return u.is_blocked ? "/denied?reason=blocked" : true;
    },
  },
});
