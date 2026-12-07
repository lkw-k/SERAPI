-- 비밀번호로 다시 복사 (spec §4.1). 사용자 비밀번호로 암호화한 키 사본: salt(16) | iv(12) | tag(16) | 암호문
-- 비밀번호는 저장하지 않는다. NULL이면 다시 복사 불가(재발급만)
ALTER TABLE api_keys ADD COLUMN key_enc bytea;
