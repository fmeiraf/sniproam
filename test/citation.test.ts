import assert from "node:assert/strict";
import test from "node:test";
import { citationWindow } from "../citation.ts";

test("focuses the exact quote without dumping a long shell command", () => {
  const quote = "sed -n '236,276p'";
  const text = `header\n${"x".repeat(160)}; ${quote} path; ${"y".repeat(160)}\nfooter`;
  const result = citationWindow(text, quote, 12);
  assert.equal(result?.quote, quote);
  assert.equal(result?.before.length, 12);
  assert.equal(result?.after.length, 12);
  assert.equal(result?.trimmedBefore, true);
  assert.equal(result?.trimmedAfter, true);
});

test("keeps a multi-line quote verbatim and omits unrelated surrounding lines", () => {
  assert.deepEqual(citationWindow("before\none\ntwo\nafter", "one\ntwo"), {
    before: "", quote: "one\ntwo", after: "", trimmedBefore: false, trimmedAfter: false,
  });
  assert.equal(citationWindow("source", "missing"), undefined);
});
