export type Delta = { content?: string; reasoning?: string; usage?: { prompt_tokens: number; completion_tokens: number } };

/** SSE 텍스트 덩어리를 받아 완성된 줄만 해석하고, 남은 조각을 돌려준다 (OpenAI 호환 stream) */
export function parseSSE(buf: string): { deltas: Delta[]; rest: string; done: boolean } {
  const lines = buf.split("\n");
  const rest = lines.pop() ?? "";
  const deltas: Delta[] = [];
  let done = false;
  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") {
      done = true;
      continue;
    }
    try {
      const j = JSON.parse(data);
      const d = j.choices?.[0]?.delta ?? {};
      deltas.push({ content: d.content ?? undefined, reasoning: d.reasoning_content ?? undefined, usage: j.usage ?? undefined });
    } catch {
      // 깨진 줄은 건너뛴다
    }
  }
  return { deltas, rest, done };
}
