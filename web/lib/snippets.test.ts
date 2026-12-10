import assert from "node:assert/strict";
import test from "node:test";
import { embedSnippets, keyClipboard, snippets } from "./snippets.ts";

test("keyClipboard: 이름과 키를 함께, .env 형식으로", () => {
  assert.equal(keyClipboard("과제용", "gsm-abc"), "# SERAPI 키 이름: 과제용\nSERAPI_API_KEY=gsm-abc");
});

test("snippets: 키가 있으면 넣고, 없으면 환경변수 참조", () => {
  assert.match(snippets("gsm-abc").cURL, /Bearer gsm-abc/);
  assert.match(snippets().Python, /os\.environ\["SERAPI_API_KEY"\]/);
});

test("embedSnippets: 채팅과 같은 언어, /embeddings 호출, 키 반영", () => {
  assert.deepEqual(Object.keys(embedSnippets()), Object.keys(snippets()));
  assert.match(embedSnippets("gsm-abc").cURL, /\/embeddings[\s\S]*Bearer gsm-abc/);
  assert.match(embedSnippets().Python, /os\.environ\["SERAPI_API_KEY"\]/);
});
