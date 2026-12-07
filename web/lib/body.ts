/** JSON 요청 본문 읽기 — 크기 제한 (Content-Length 없는 chunked 전송 대비) */
export /** 본문을 max 바이트까지만 읽는다. 넘으면 null (Content-Length 없는 chunked 전송 대비) */
async function readLimited(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get("content-length")) > max) return null;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** max 바이트까지 읽어 JSON 객체로. 너무 크면 "too_large", 비었거나 깨졌으면 {} */
export async function readJson(req: Request, max: number): Promise<Record<string, unknown> | "too_large"> {
  const raw = await readLimited(req, max);
  if (raw === null) return "too_large";
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
