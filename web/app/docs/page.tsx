const BASE_URL = process.env.NEXT_PUBLIC_GATEWAY_URL || "https://<게이트웨이 주소>/v1";
const MODEL = process.env.NEXT_PUBLIC_MODEL_ID || "gemma-4-26b-a4b-it";

const CURL = `curl ${BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $SERAPI_KEY" -H "Content-Type: application/json" \\
  -d '{"model":"${MODEL}","messages":[{"role":"user","content":"안녕"}]}'`;

const PYTHON = `import os
from openai import OpenAI

client = OpenAI(base_url="${BASE_URL}", api_key=os.environ["SERAPI_KEY"])

r = client.chat.completions.create(
    model="${MODEL}",
    messages=[{"role": "user", "content": "안녕"}],
)
print(r.choices[0].message.content)

# 스트리밍
stream = client.chat.completions.create(
    model="${MODEL}",
    messages=[{"role": "user", "content": "짧은 시를 써 줘"}],
    stream=True,
)
for chunk in stream:
    print(chunk.choices[0].delta.content or "", end="", flush=True)`;

// spec §8.7
const ERRORS: [number, string, string][] = [
  [400, "invalid_request", "요청 본문이 JSON 객체가 아님"],
  [401, "invalid_api_key", "키가 없거나 틀림"],
  [403, "key_revoked", "폐기된 키"],
  [403, "user_blocked", "차단된 계정"],
  [429, "rate_limited", "분당 한도·동시 요청 초과 (Retry-After 초 후 재시도)"],
  [502, "upstream_unavailable", "모델 서버 연결 실패"],
  [503, "over_capacity", "전체 사용자가 많아 대기 시간 초과"],
];

export default function DocsPage() {
  return (
    <>
      <h1>사용법</h1>
      <p>OpenAI 호환 API입니다. OpenAI SDK에서 base_url과 키만 바꾸면 됩니다.</p>
      <ul>
        <li>
          base_url: <code>{BASE_URL}</code>
        </li>
        <li>
          모델: <code>{MODEL}</code>
        </li>
      </ul>

      <p role="note">
        <strong>키는 서버·스크립트에서만 쓰세요.</strong> 브라우저 프론트엔드 코드에 넣으면 누구나 키를 볼 수
        있습니다. 키가 새어 나갔다면 <a href="/keys">키 관리</a>에서 바로 폐기하세요.
      </p>

      <h2>curl</h2>
      <pre>{CURL}</pre>

      <h2>Python (openai SDK)</h2>
      <pre>{PYTHON}</pre>

      <h2>제한</h2>
      <ul>
        <li>키당 분당 20회, 동시 요청 2개</li>
        <li>폐기한 키는 최대 1분 뒤부터 거부됩니다</li>
      </ul>

      <h2>에러</h2>
      <table>
        <thead>
          <tr>
            <th>HTTP</th>
            <th>code</th>
            <th>상황</th>
          </tr>
        </thead>
        <tbody>
          {ERRORS.map(([status, code, desc]) => (
            <tr key={code}>
              <td>{status}</td>
              <td>
                <code>{code}</code>
              </td>
              <td>{desc}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
