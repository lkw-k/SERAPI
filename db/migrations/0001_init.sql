-- gen_random_uuid()는 Postgres 13+ 내장 (확장 불필요)
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text,
  image         text,
  is_admin      boolean NOT NULL DEFAULT false,
  is_blocked    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE api_keys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
  prefix       text NOT NULL,
  key_hash     text NOT NULL UNIQUE CHECK (char_length(key_hash) = 64),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
-- 내 활성 키 목록·개수
CREATE INDEX api_keys_user_active_idx ON api_keys (user_id) WHERE revoked_at IS NULL;

CREATE TABLE usage_logs (
  id                bigserial PRIMARY KEY,
  key_id            uuid NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ts                timestamptz NOT NULL DEFAULT now(),
  model             text,
  prompt_tokens     integer,
  completion_tokens integer,
  status            smallint NOT NULL,   -- HTTP 상태 코드 (클라이언트 중단은 499)
  latency_ms        integer NOT NULL
);
-- /api/usage (사용자별 기간 조회), 키별 조회
CREATE INDEX usage_logs_user_ts_idx ON usage_logs (user_id, ts DESC);
CREATE INDEX usage_logs_key_ts_idx  ON usage_logs (key_id, ts DESC);
