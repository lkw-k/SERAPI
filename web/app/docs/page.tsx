import Link from "next/link";
import { BASE_URL, MODEL, snippets } from "@/lib/snippets";

export const metadata = { title: "사용법 · SERAPI" };

// spec §8.7
const ERRORS: [number, string, string][] = [
  [400, "invalid_request", "요청 본문이 JSON 객체가 아님"],
  [401, "invalid_api_key", "키가 없거나 틀림"],
  [403, "key_revoked", "폐기된 키"],
  [400, "web_search_unavailable", "서버에서 웹 검색이 꺼져 있음"],
  [403, "key_disabled", "꺼 둔 키 (키 화면에서 다시 켜기)"],
  [403, "user_blocked", "차단된 계정"],
  [413, "request_too_large", "요청 본문이 너무 큼"],
  [429, "rate_limited", "분당 한도·동시 요청 초과 (Retry-After 초 후 재시도)"],
  [502, "upstream_unavailable", "모델 서버 연결 실패"],
  [503, "over_capacity", "전체 사용자가 많아 대기 시간 초과"],
];

export default function DocsPage() {
  const code = snippets();
  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>사용법</h1>
          <p>OpenAI 호환 API입니다. OpenAI SDK에서 base_url과 키만 바꾸면 됩니다.</p>
        </div>
        <Link href="/keys" className="btn btn-primary">
          API 키 받기
        </Link>
      </div>

      <div className="grid-3 stagger">
        <div className="tile">
          <div className="step-no">1</div>
          <h3>키 발급</h3>
          <p>
            <Link href="/keys">API 키</Link> 화면에서 키를 만들고 복사합니다.
          </p>
        </div>
        <div className="tile">
          <div className="step-no">2</div>
          <h3>환경변수에 저장</h3>
          <p>
            <code className="chip">SERAPI_API_KEY</code>에 넣습니다. 코드에 직접 쓰지 마세요.
          </p>
        </div>
        <div className="tile">
          <div className="step-no">3</div>
          <h3>호출</h3>
          <p>
            base_url <code className="chip">{BASE_URL}</code>, 모델 <code className="chip">{MODEL}</code>
          </p>
        </div>
      </div>

      <section className="prose">
        <h2>curl</h2>
        <pre className="code">{code.cURL}</pre>
        <h2>Python (openai SDK, 스트리밍)</h2>
        <pre className="code">{code.Python}</pre>
        <h2>JavaScript (openai SDK)</h2>
        <pre className="code">{code.JavaScript}</pre>

        <h2>웹 검색 (최신 정보)</h2>
        <p>
          본문에 <code>&quot;web_search&quot;: true</code>를 넣으면 게이트웨이가 마지막 질문으로 웹을 검색해 오늘 날짜와
          결과를 모델에 함께 넘깁니다. 답의 <code>[1]</code> 같은 번호는 출처 번호이고, 출처 목록(제목·URL)은 응답 헤더{" "}
          <code>X-Serapi-Sources</code>에 base64 JSON으로 옵니다. Python SDK는{" "}
          <code>extra_body=&#123;&quot;web_search&quot;: True&#125;</code>로 넣으세요.
        </p>

        <h2>제한</h2>
        <ul>
          <li>키당 분당 20회, 동시 요청 2개</li>
          <li>폐기한 키는 최대 1분 뒤부터 거부됩니다</li>
          <li>
            Gemma는 답하기 전에 생각(reasoning)하는 데 토큰을 씁니다. <code>max_tokens</code>를 작게 주면 답이
            비어 올 수 있으니 넉넉히(1000 이상) 주세요
          </li>
        </ul>
      </section>

      <section className="card" aria-labelledby="err-title">
        <div className="card-head">
          <h2 id="err-title">에러</h2>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>HTTP</th>
                <th>code</th>
                <th>상황</th>
              </tr>
            </thead>
            <tbody>
              {ERRORS.map(([status, c, desc]) => (
                <tr key={c}>
                  <td>
                    <span className="tag bad">{status}</span>
                  </td>
                  <td>
                    <code>{c}</code>
                  </td>
                  <td>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
