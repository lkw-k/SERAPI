import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { BASE } from "@/lib/base";
import { snippets } from "@/lib/snippets";
import { Arrow, Code, GitHub, KeyRound, Search, Sparkles } from "./_ui/icons";

const FEATURES = [
  { icon: <GitHub size={16} />, title: "가입 없이 바로 시작", body: "GitHub 계정으로 로그인하면 끝. 따로 회원가입하거나 결제 정보를 넣을 필요가 없어요." },
  { icon: <Code size={16} />, title: "쓰던 코드 그대로", body: "OpenAI 호환이라 base_url과 키만 바꾸면 돼요. 스트리밍도 그대로 동작해요." },
  { icon: <Sparkles size={16} />, title: "채팅으로 먼저 써 보기", body: "코드를 짜기 전에 채팅 화면에서 내 키로 바로 대화해 볼 수 있어요." },
  { icon: <Search size={16} />, title: "최신 정보도 척척", body: "웹 검색을 켜면 오늘 날짜와 검색 결과를 읽고 출처를 달아 답해요." },
  { icon: <KeyRound size={16} />, title: "키 관리는 클릭 한 번", body: "켜고 끄기, 재발급, 비밀번호로 다시 복사까지 키 화면에서 다 돼요." },
];

const STEPS = [
  { title: "GitHub로 로그인", body: "학교 이메일이 인증된 GitHub 계정이면 바로 들어갈 수 있어요." },
  { title: "API 키 만들기", body: "이름만 정하면 키가 나와요. 비밀번호를 정해 두면 나중에 다시 복사할 수 있어요." },
  { title: "코드에 붙여 넣기", body: "예제 코드를 복사해 키만 넣으면 끝. 채팅에서 먼저 써 봐도 돼요." },
];

async function startLogin() {
  "use server";
  await signIn("github", { redirectTo: `${BASE}/keys` });
}

/** 아이콘을 누르면 GitHub 로그인으로 넘어간다 */
function IconLogin({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <form action={startLogin}>
      <button type="submit" className="step-no icon-login" aria-label={`${label} — GitHub로 로그인`} title="GitHub로 로그인">
        {children}
      </button>
    </form>
  );
}

/** 로그인 전 첫 화면 (spec §7). 키·채팅 화면과 같은 부품(card·tile·code-card)을 쓴다 */
export default async function Home() {
  if (await auth()) redirect("/keys");
  return (
    <main className="page">
      <div className="hero-grid stagger">
        <section className="card hero-card">
          <span className="tag">Gemma 4 · OpenAI 호환</span>
          <h1>API 키 하나로, AI를 바로.</h1>
          <p>로그인하고 키를 받으면 준비 끝. 쓰던 코드에 붙이거나 채팅에서 바로 써 보세요.</p>
          <div className="row-actions">
            <GitHubStart />
            <a href="#steps" className="btn btn-soft">
              사용 방법 보기
            </a>
          </div>
        </section>
        <section className="code-card" aria-labelledby="hero-code">
          <div className="code-card-head">
            <div>
              <h2 id="hero-code">이 코드면 바로 동작해요</h2>
              <p>키만 바꿔 넣으세요</p>
            </div>
          </div>
          <pre>{snippets().Python}</pre>
        </section>
      </div>

      <section className="card" aria-labelledby="why-title">
        <div className="card-head">
          <h2 id="why-title">왜 SERAPI인가요?</h2>
        </div>
        <div className="grid-3 feature-grid stagger">
          {FEATURES.map((f) => (
            <div key={f.title} className="tile">
              <IconLogin label={f.title}>{f.icon}</IconLogin>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="page-head" id="steps">
        <div>
          <h1>세 단계면 충분해요</h1>
          <p>처음 로그인부터 첫 응답까지 1분이면 돼요.</p>
        </div>
      </div>
      <div className="grid-3 stagger">
        {STEPS.map((s, i) => (
          <div key={s.title} className="tile">
            <IconLogin label={s.title}>{i + 1}</IconLogin>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
          </div>
        ))}
      </div>

      <section className="notice">
        <span className="notice-icon cta-icon">
          <Arrow size={16} />
        </span>
        <p>
          <strong>지금 첫 API 키를 만들어 보세요.</strong> GitHub 계정 하나면 바로 시작할 수 있어요.
        </p>
        <GitHubStart small />
      </section>
    </main>
  );
}

function GitHubStart({ small = false }: { small?: boolean }) {
  return (
    <form action={startLogin}>
      <button type="submit" className={`btn btn-primary${small ? " btn-sm" : ""}`}>
        <GitHub size={small ? 14 : 16} />
        GitHub로 시작하기
      </button>
    </form>
  );
}
