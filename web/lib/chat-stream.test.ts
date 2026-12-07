import assert from "node:assert/strict";
import test from "node:test";
import { parseSSE } from "./chat-stream.ts";

test("parseSSE: 내용·생각·usage·DONE, 잘린 줄은 남긴다", () => {
  const buf =
    'data: {"choices":[{"delta":{"reasoning_content":"음"}}]}\n' +
    'data: {"choices":[{"delta":{"content":"안녕"}}]}\n\n' +
    'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2}}\n' +
    "data: [DONE]\n" +
    'data: {"choi';
  const r = parseSSE(buf);
  assert.deepEqual(r.deltas.map((d) => d.reasoning ?? d.content ?? d.usage?.completion_tokens), ["음", "안녕", 2]);
  assert.equal(r.done, true);
  assert.equal(r.rest, 'data: {"choi');
});
