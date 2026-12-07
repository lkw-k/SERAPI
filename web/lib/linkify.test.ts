import assert from "node:assert/strict";
import { test } from "node:test";
import { linkify } from "./linkify.ts";

test("일반 URL·마크다운 링크를 링크로, 끝 구두점은 제외", () => {
  assert.deepEqual(linkify("기상청 https://www.weather.go.kr/w/index.do. 참고"), [
    { text: "기상청 " },
    { text: "https://www.weather.go.kr/w/index.do", href: "https://www.weather.go.kr/w/index.do" },
    { text: ". 참고" },
  ]);
  assert.deepEqual(linkify("[파이썬 문서](https://docs.python.org/ko/) 보세요"), [
    { text: "파이썬 문서", href: "https://docs.python.org/ko/" },
    { text: " 보세요" },
  ]);
  assert.deepEqual(linkify("(https://a.com/x)"), [{ text: "(" }, { text: "https://a.com/x", href: "https://a.com/x" }, { text: ")" }]);
});

test("http(s)가 아닌 링크는 텍스트 그대로", () => {
  assert.deepEqual(linkify("[클릭](javascript:alert(1))"), [{ text: "[클릭](javascript:alert(1))" }]);
});
