import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedEmail } from "./domain.ts";
import { generateKey, hashKey } from "./keys.ts";

test("generateKey: gsm- + base62 43자", () => {
  for (let i = 0; i < 1000; i++) assert.match(generateKey(), /^gsm-[0-9A-Za-z]{43}$/);
  assert.notEqual(generateKey(), generateKey());
});

test("hashKey: SHA-256 hex", () => {
  assert.equal(hashKey("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("allowedEmail: hd·email_verified·도메인 모두 확인", () => {
  const ok = { hd: "gsm.hs.kr", email_verified: true, email: "A@GSM.hs.kr" };
  assert.equal(allowedEmail(ok, "gsm.hs.kr"), "a@gsm.hs.kr");
  assert.equal(allowedEmail(undefined, "gsm.hs.kr"), null);
  assert.equal(allowedEmail({ ...ok, hd: undefined }, "gsm.hs.kr"), null);
  assert.equal(allowedEmail({ ...ok, email_verified: false }, "gsm.hs.kr"), null);
  assert.equal(allowedEmail({ ...ok, email: "a@gmail.com" }, "gsm.hs.kr"), null);
  assert.equal(allowedEmail({ ...ok, email: "a@evilgsm.hs.kr" }, "gsm.hs.kr"), null);
});
