import postgres from "postgres";

// dev 핫 리로드 때마다 풀이 새로 생기지 않게 전역에 하나만 둔다
const g = globalThis as { sql?: postgres.Sql };
export const sql = (g.sql ??= postgres(process.env.DATABASE_URL as string, { max: 5 }));

export type KeyRow = {
  id: string;
  name: string;
  prefix: string;
  created_at: Date;
  last_used_at: Date | null;
  disabled_at: Date | null;
  recoverable: boolean; // 비밀번호로 다시 복사 가능 (spec §4.1)
};

export const listKeys = (userId: string) => sql<KeyRow[]>`
  SELECT id, name, prefix, created_at, last_used_at, disabled_at, key_enc IS NOT NULL AS recoverable FROM api_keys
  WHERE user_id = ${userId} AND revoked_at IS NULL
  ORDER BY created_at DESC`;
