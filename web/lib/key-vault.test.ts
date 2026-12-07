import assert from "node:assert/strict";
import { test } from "node:test";
import { passwordError, seal, unseal } from "./key-vault.ts";

test("맞는 비밀번호로만 풀리고, 매번 다른 암호문", async () => {
  const key = "gsm-" + "a".repeat(43);
  const a = await seal(key, "비밀번호1234");
  const b = await seal(key, "비밀번호1234");
  assert.notDeepEqual(a, b);
  assert.ok(!a.includes(Buffer.from(key)));
  assert.equal(await unseal(a, "비밀번호1234"), key);
  assert.equal(await unseal(a, "틀린비밀번호12"), null);
});

test("비밀번호 길이 검사", () => {
  assert.ok(passwordError("short"));
  assert.ok(passwordError(123));
  assert.equal(passwordError("12345678"), null);
  assert.ok(passwordError("x".repeat(129)));
});
