import Link from "next/link";
import { auth, signIn } from "@/auth";

export default async function Home() {
  const session = await auth();
  return (
    <>
      <h1>SERAPI</h1>
      <p>학교 서버의 Gemma 4 26B 모델을 학교 구글 계정으로 발급한 API 키로 호출하세요.</p>
      {session ? (
        <p>
          <Link href="/keys">내 API 키 관리 →</Link>
        </p>
      ) : (
        <form
          action={async () => {
            "use server";
            await signIn("google", { redirectTo: "/keys" });
          }}
        >
          <button type="submit">학교 계정으로 로그인</button>
        </form>
      )}
    </>
  );
}
