import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { BASE } from "@/lib/base";
import { BASE_URL, MODEL } from "@/lib/snippets";
import { Code, GitHub, KeyRound, Search, Server } from "./_ui/icons";

const DOMAIN = process.env.ALLOWED_DOMAIN || "gsm.hs.kr";

const FEATURES = [
  { icon: <Code size={18} />, title: "OpenAI 코드 그대로", body: "openai SDK에서 base_url과 키만 바꾸면 돼요. 스트리밍도 지원해요." },
  { icon: <Server size={18} />, title: "학교 GPU에서 무료로", body: `${MODEL} 모델이 학교 서버에서 돌아요. 결제 카드도, 사용료도 없어요.` },
  { icon: <Search size={18} />, title: "최신 정보는 웹 검색으로", body: "web_search를 켜면 오늘 날짜와 검색한 페이지를 읽고 출처 번호를 달아 답해요." },
  { icon: <KeyRound size={18} />, title: "키는 내가 관리", body: "키마다 켜고 끄기, 재발급, 비밀번호로 다시 복사. 사용량도 바로 보여요." },
];

const STEPS = [
  { title: "GitHub로 로그인", body: `학교 이메일(@${DOMAIN})이 인증된 GitHub 계정이면 따로 가입할 필요가 없어요.` },
  { title: "API 키 발급", body: "이름을 붙여 키를 만들어요. 비밀번호를 정해 두면 나중에 다시 복사할 수 있어요." },
  { title: "코드에 붙여 넣기", body: "예제 코드를 복사해 키만 넣으면 끝. 채팅 화면에서 먼저 써 봐도 돼요." },
];

/** 로그인 전 첫 화면 (spec §7). 로그인했으면 키 화면으로 */
export default async function Home() {
  if (await auth()) redirect("/keys");
  return (
    <main className="lp">
      <section className="lp-hero">
        <div className="lp-in lp-hero-grid">
          <div>
            <span className="lp-badge">광주소프트웨어마이스터고 학생 전용</span>
            <h1>
              학교 GPU로 돌리는
              <br />
              나만의 AI API.
            </h1>
            <p className="lp-lead">Gemma 4를 OpenAI 호환 API로. 키 하나로 프로젝트에 바로 붙이세요.</p>
            <div className="lp-actions">
              <GitHubStart />
              <a href="#steps" className="btn lp-btn-outline">
                어떻게 쓰나요?
              </a>
            </div>
          </div>
          <Preview />
        </div>
      </section>

      <section className="lp-sec" id="features">
        <div className="lp-in">
          <h2>왜 SERAPI인가요?</h2>
          <p className="lp-sub">AI 기능이 필요할 때마다 결제와 키 관리로 헤매지 않게 했어요.</p>
          <div className="lp-features">
            {FEATURES.map((f) => (
              <div key={f.title} className="lp-feature">
                <span className="lp-feature-icon">{f.icon}</span>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-sec lp-alt" id="steps">
        <div className="lp-in">
          <h2>세 단계면 충분해요</h2>
          <p className="lp-sub">처음 로그인부터 첫 응답까지 1분이면 돼요.</p>
          <ol className="lp-steps">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="lp-step-no mono">{String(i + 1).padStart(2, "0")}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
          <div className="lp-cta">
            <div>
              <h2>지금 첫 API 키를 만들어 보세요</h2>
              <p>GitHub 계정 하나면 바로 시작할 수 있어요.</p>
            </div>
            <GitHubStart light />
          </div>
          <footer className="lp-foot">© SERAPI · 광주소프트웨어마이스터고 · 학교 서버 Gemma 4</footer>
        </div>
      </section>
    </main>
  );
}

function GitHubStart({ light = false }: { light?: boolean }) {
  return (
    <form
      action={async () => {
        "use server";
        await signIn("github", { redirectTo: `${BASE}/keys` });
      }}
    >
      <button type="submit" className={`btn ${light ? "lp-btn-light" : "lp-btn-main"}`}>
        <GitHub size={16} />
        GitHub로 시작하기
      </button>
    </form>
  );
}

/** 히어로 오른쪽: 실제 호출 한 번을 보여 주는 카드 */
function Preview() {
  return (
    <div className="lp-preview" aria-label="API 호출 예시">
      <div className="lp-preview-head">
        <span className="lp-ok">200 OK</span>
        <strong>POST /v1/chat/completions</strong>
        <span className="muted">첫 토큰 0.4초</span>
      </div>
      <p className="lp-preview-url mono">{BASE_URL.replace(/^https?:\/\//, "")}</p>
      <div className="lp-rows">
        <div><span className="mono">model</span><span className="mono">{MODEL}</span></div>
        <div><span className="mono">messages</span><span>&quot;오늘 광주 날씨 어때?&quot;</span></div>
        <div><span className="mono">stream</span><span className="lp-hl">true</span></div>
        <div><span className="mono">web_search</span><span className="lp-hl">true</span></div>
      </div>
      <p className="lp-answer">오늘 광주는 맑고 낮 기온은 11도 안팎이에요 [1]. 오후에는 바람이 조금 불어요 [2].</p>
      <p className="lp-preview-foot">출처 2개 · 토큰 입력 471 / 출력 73</p>
    </div>
  );
}
