export const BASE_URL = process.env.NEXT_PUBLIC_GATEWAY_URL || "https://<게이트웨이 주소>/v1";
export const MODEL = process.env.NEXT_PUBLIC_MODEL_ID || "gemma-4-26b-a4b-it";
export const EMBED_MODEL = process.env.NEXT_PUBLIC_EMBED_MODEL_ID || "qwen3-embedding-4b";

/** 언어별 예제 코드. key를 주면 방금 발급한 키가, 없으면 환경변수 참조가 들어간다 */
export function snippets(key?: string) {
  const sh = key ?? "$SERAPI_API_KEY";
  const py = key ? `"${key}"` : 'os.environ["SERAPI_API_KEY"]';
  const js = key ? `"${key}"` : "process.env.SERAPI_API_KEY";
  return {
    cURL: `curl ${BASE_URL}/chat/completions \\
  -H "Authorization: Bearer ${sh}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${MODEL}",
    "messages": [{"role": "user", "content": "안녕하세요!"}]
  }'`,
    Python: `${key ? "" : "import os\n"}from openai import OpenAI

client = OpenAI(base_url="${BASE_URL}", api_key=${py})

stream = client.chat.completions.create(
    model="${MODEL}",
    messages=[{"role": "user", "content": "안녕하세요!"}],
    stream=True,
)
for chunk in stream:
    print(chunk.choices[0].delta.content or "", end="", flush=True)`,
    JavaScript: `import OpenAI from "openai";

const client = new OpenAI({ baseURL: "${BASE_URL}", apiKey: ${js} });

const r = await client.chat.completions.create({
  model: "${MODEL}",
  messages: [{ role: "user", content: "안녕하세요!" }],
});
console.log(r.choices[0].message.content);`,
  };
}

/** 임베딩 예제 코드. 언어 키는 snippets()와 같다 */
export function embedSnippets(key?: string): ReturnType<typeof snippets> {
  const sh = key ?? "$SERAPI_API_KEY";
  const py = key ? `"${key}"` : 'os.environ["SERAPI_API_KEY"]';
  const js = key ? `"${key}"` : "process.env.SERAPI_API_KEY";
  return {
    cURL: `curl ${BASE_URL}/embeddings \\
  -H "Authorization: Bearer ${sh}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${EMBED_MODEL}",
    "input": ["안녕하세요!", "학교 서버 임베딩"]
  }'`,
    Python: `${key ? "" : "import os\n"}from openai import OpenAI

client = OpenAI(base_url="${BASE_URL}", api_key=${py})

r = client.embeddings.create(
    model="${EMBED_MODEL}",
    input=["안녕하세요!", "학교 서버 임베딩"],
)
print(len(r.data[0].embedding))  # 2560`,
    JavaScript: `import OpenAI from "openai";

const client = new OpenAI({ baseURL: "${BASE_URL}", apiKey: ${js} });

const r = await client.embeddings.create({
  model: "${EMBED_MODEL}",
  input: ["안녕하세요!", "학교 서버 임베딩"],
});
console.log(r.data[0].embedding.length); // 2560`,
  };
}

/** 키 복사 형식: 어떤 키인지 알 수 있게 이름을 주석으로 같이 넣는다 (.env에 바로 붙여 넣기 가능) */
export function keyClipboard(name: string, key: string) {
  return `# SERAPI 키 이름: ${name}\nSERAPI_API_KEY=${key}`;
}
