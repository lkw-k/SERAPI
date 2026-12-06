import Link from "next/link";

export default async function Denied({ searchParams }: PageProps<"/denied">) {
  const { reason } = await searchParams;
  return (
    <>
      <h1>로그인할 수 없습니다</h1>
      <p>
        {reason === "blocked"
          ? "차단된 계정입니다. 관리자에게 문의하세요."
          : `${process.env.ALLOWED_DOMAIN || "gsm.hs.kr"} 학교 계정으로만 로그인할 수 있습니다.`}
      </p>
      <Link href="/">처음으로</Link>
    </>
  );
}
