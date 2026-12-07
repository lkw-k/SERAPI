import assert from "node:assert/strict";
import { test } from "node:test";
import { recordFail, underLimit } from "./login-limit.ts";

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
