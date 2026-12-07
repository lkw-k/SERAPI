import Link from "next/link";

export default async function Denied({ searchParams }: PageProps<"/denied">) {
  const { reason } = await searchParams;
  return (
    <>
      <h1>로그인할 수 없습니다</h1>
      {reason === "blocked" ? (
        <p>차단된 계정입니다. 관리자에게 문의하세요.</p>
      ) : (
        <>
          <p>
            GitHub 계정에 인증된 학교 이메일(@{process.env.ALLOWED_DOMAIN || "gsm.hs.kr"})이 있어야 로그인할 수
            있습니다.
          </p>
          <ol>
            <li>
              <a href="https://github.com/settings/emails" target="_blank" rel="noreferrer">
                GitHub 이메일 설정
              </a>
              에서 학교 이메일을 추가합니다.
            </li>
            <li>학교 메일함에 온 GitHub 인증 메일의 링크를 누릅니다.</li>
            <li>다시 로그인합니다. 기본(primary) 이메일로 바꿀 필요는 없습니다.</li>
          </ol>
        </>
      )}
      <Link href="/">처음으로</Link>
    </>
  );
}
