import assert from "node:assert/strict";
import { test } from "node:test";
import { schoolEmail } from "./domain.ts";
import { generateKey, hashKey } from "./keys.ts";

test("generateKey: gsm- + base62 43자", () => {
  for (let i = 0; i < 1000; i++) assert.match(generateKey(), /^gsm-[0-9A-Za-z]{43}$/);
  assert.notEqual(generateKey(), generateKey());
});

test("hashKey: SHA-256 hex", () => {
  assert.equal(hashKey("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("schoolEmail: GitHub가 인증한 학교 이메일만", () => {
  const d = "gsm.hs.kr";
  assert.equal(schoolEmail([{ email: "me@gmail.com", verified: true }, { email: "S@GSM.hs.kr", verified: true }], d), "s@gsm.hs.kr");
  assert.equal(schoolEmail([{ email: "s@gsm.hs.kr", verified: false }], d), null);
  assert.equal(schoolEmail([{ email: "s@evilgsm.hs.kr", verified: true }], d), null);
  assert.equal(schoolEmail([{ email: "s@gsm.hs.kr.evil.com", verified: true }], d), null);
  assert.equal(schoolEmail({ message: "Bad credentials" }, d), null);
  assert.equal(schoolEmail([null, { verified: true }], d), null);
});
