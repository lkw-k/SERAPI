// 채팅 답변의 URL을 눌러 들어갈 수 있게 조각으로 나눈다. http(s)만 링크로 (javascript: 등 차단)
export type Seg = { text: string; href?: string };

const RE = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"'`\]\[)(]+/g;
const TRAIL = /[.,;:!?。、]+$/; // 문장 끝 구두점은 URL에서 뺀다

export function linkify(s: string): Seg[] {
  const out: Seg[] = [];
  let last = 0;
  for (const m of s.matchAll(RE)) {
    const [whole, label, mdUrl] = m;
    const url = mdUrl ? whole : whole.replace(TRAIL, ""); // 끝 구두점은 다음 일반 텍스트로
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push(mdUrl ? { text: label, href: mdUrl } : { text: url, href: url });
    last = m.index + url.length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}
