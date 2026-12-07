import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCb, type ScryptOptions } from "node:crypto";

// 키 비밀번호 암호화 사본 (spec §4.1): salt(16) | iv(12) | tag(16) | 암호문
const scrypt = (pw: string, salt: Buffer, opts: ScryptOptions) =>
  new Promise<Buffer>((ok, err) => scryptCb(pw, salt, 32, opts, (e, k) => (e ? err(e) : ok(k))));
const OPTS: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const passwordError = (pw: unknown): string | null => {
  const min = Number(process.env.KEY_PASSWORD_MIN) || 8;
  if (typeof pw !== "string") return "비밀번호가 필요합니다";
  const n = [...pw].length;
  return n < min || n > 128 ? `비밀번호는 ${min}~128자여야 합니다` : null;
};

export async function seal(key: string, password: string): Promise<Buffer> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", await scrypt(password, salt, OPTS), iv);
  const ct = Buffer.concat([c.update(key, "utf8"), c.final()]);
  return Buffer.concat([salt, iv, c.getAuthTag(), ct]);
}

/** 비밀번호가 틀리면(GCM 인증 실패) null */
export async function unseal(blob: Buffer, password: string): Promise<string | null> {
  const d = createDecipheriv("aes-256-gcm", await scrypt(password, blob.subarray(0, 16), OPTS), blob.subarray(16, 28));
  d.setAuthTag(blob.subarray(28, 44));
  try {
    return Buffer.concat([d.update(blob.subarray(44)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
