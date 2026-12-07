-- 키 끄기/켜기 (spec §4). null = 켜짐
ALTER TABLE api_keys ADD COLUMN disabled_at timestamptz;
