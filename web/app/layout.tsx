import type { Metadata } from "next";
import Link from "next/link";
import { auth, signOut } from "@/auth";
import { BASE } from "@/lib/base";
import { Sparkles } from "./_ui/icons";
import "./globals.css";

export const metadata: Metadata = {
  title: "SERAPI",
  description: "학교 서버 Gemma 모델 API 키 발급",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const user = session?.user;
  return (
    <html lang="ko">
      <body>
        <header className="nav">
          <div className="nav-in">
            <Link href="/" className="brand">
              <span className="logo">
                <Sparkles />
              </span>
              SERAPI
            </Link>
            <span className="pill-tag">Gemma 4 API</span>
            <nav className="nav-links" aria-label="주 메뉴">
              {user && <Link href="/keys">API 키</Link>}
              {user && <Link href="/chat">채팅</Link>}
              <Link href="/docs">사용법</Link>
            </nav>
            {user && (
              <div className="nav-right">
                <div className="me">
                  {user.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- GitHub 아바타, 이미지 최적화 서버 불필요
                    <img className="avatar" src={user.image} alt="" />
                  ) : (
                    <span className="avatar">{user.email?.[0]?.toUpperCase()}</span>
                  )}
                  <span>{user.email}</span>
                </div>
                <form
                  action={async () => {
                    "use server";
                    await signOut({ redirectTo: `${BASE}/` });
                  }}
                >
                  <button type="submit" className="btn btn-ghost">
                    로그아웃
                  </button>
                </form>
              </div>
            )}
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
