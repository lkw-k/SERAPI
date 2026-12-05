import { createHash } from "node:crypto";

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** `gsm-` + 랜덤 32바이트 base62 43자 (spec §4) */
export function generateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let s = "";
  while (n > 0n) {
    s = BASE62[Number(n % 62n)] + s;
    n /= 62n;
  }
  return "gsm-" + s.padStart(43, "0");
}

export const hashKey = (key: string) => createHash("sha256").update(key, "utf8").digest("hex");
