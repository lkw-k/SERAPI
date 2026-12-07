import assert from "node:assert/strict";
import { test } from "node:test";
import { issuedAfterRevoke, recordFail, revokeSessions, underLimit } from "./login-limit.ts";

test("실패가 한도에 차면 잠금 시간 동안 잠기고, 창이 지나면 풀린다", () => {
  process.env.ADMIN_LOGIN_MAX_FAILS = "3";
  process.env.ADMIN_LOGIN_LOCK_MIN = "15";
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) {
    assert.equal(underLimit(t0 + i), true);
    recordFail(t0 + i);
  }
  assert.equal(underLimit(t0 + 10), false);
  assert.equal(underLimit(t0 + 15 * 60 * 1000 + 10), true);
});

test("로그아웃 전에 발급한 세션은 무효, 그 뒤 세션은 유효", () => {
  revokeSessions(5000);
  assert.equal(issuedAfterRevoke(4999), false);
  assert.equal(issuedAfterRevoke(5001), true);
});
