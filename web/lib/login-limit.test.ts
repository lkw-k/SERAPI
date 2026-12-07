import assert from "node:assert/strict";
import { test } from "node:test";
import { issuedAfterRevoke, makeLimiter, revokeSessions } from "./login-limit.ts";

test("실패가 한도에 차면 잠금 시간 동안 잠기고, 창이 지나면 풀린다 (대상별)", () => {
  process.env.T_MAX = "3";
  process.env.T_LOCK = "15";
  const l = makeLimiter("T_MAX", 10, "T_LOCK", 60);
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) {
    assert.equal(l.under("a", t0 + i), true);
    l.fail("a", t0 + i);
  }
  assert.equal(l.under("a", t0 + 10), false);
  assert.equal(l.under("b", t0 + 10), true); // 다른 키는 영향 없음
  assert.equal(l.under("a", t0 + 15 * 60 * 1000 + 10), true);
});

test("로그아웃 전에 발급한 세션은 무효, 그 뒤 세션은 유효", () => {
  revokeSessions(5000);
  assert.equal(issuedAfterRevoke(4999), false);
  assert.equal(issuedAfterRevoke(5001), true);
});
