import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { BASE } from "@/lib/base";
import { GitHub, KeyRound } from "./_ui/icons";

export default async function Home() {
  if (await auth()) redirect("/keys");
  return (
    <main className="auth">
      <div className="orb a" />
      <div className="orb b" />
      <div>
        <div className="auth-card">
          <div className="auth-icon">
            <KeyRound size={24} />
          </div>
          <h1>SERAPI</h1>
          <p>
            학교 서버의 Gemma 4 26B를 OpenAI 호환 API로.
            <br />
            로그인하고 바로 API 키를 발급하세요.
          </p>
          <form
            action={async () => {
              "use server";
              await signIn("github", { redirectTo: `${BASE}/keys` });
            }}
          >
            <button type="submit" className="btn btn-dark btn-lg">
              <GitHub />
              GitHub로 로그인
            </button>
          </form>
          <p className="auth-foot">
            학교 이메일(@{process.env.ALLOWED_DOMAIN || "gsm.hs.kr"})이 인증된 GitHub 계정만 쓸 수 있습니다.
          </p>
        </div>
        <p className="auth-note">
          <Link href="/docs">사용법 먼저 보기</Link>
        </p>
      </div>
    </main>
  );
}
