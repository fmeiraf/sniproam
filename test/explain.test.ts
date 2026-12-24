import assert from "node:assert/strict";
import test from "node:test";
import type { Report } from "../contract.ts";
import { readExplanations } from "../explain.ts";

const findings: Report["findings"] = [
  { key: "one", kind: "tool", title: "edit", entry: 1, verdict: "match", parts: [
    { label: "Input", clipped: false, text: "SELECT id FROM reports;" },
  ] },
  { key: "two", kind: "message", title: "Agent message", entry: 2, verdict: "unclear", parts: [
    { label: "Message", clipped: false, text: "I plan to apply the business_reporting filter." },
  ] },
];
const row = { index: 0, headline: "Visible query omits the filter", reason: "The captured query ends without a WHERE clause.", quote: "FROM reports;", part: "Input" };

test("accepts only citations present in the named source of the same item", () => {
  const parse = (...explanations: unknown[]) => readExplanations(JSON.stringify({ explanations }), findings);
  assert.equal(parse(row).get(0)?.headline, row.headline);
  assert.equal(parse({ ...row, quote: "business_reporting" }).size, 0);
  assert.equal(parse({ ...row, part: "Output" }).size, 0);
  assert.equal(parse({ ...row, index: 1 }).size, 0);
  assert.equal(parse({ ...row, index: 4 }).size, 0);
  assert.equal(parse({ ...row, reason: "x".repeat(321) }).size, 0);
  assert.equal(parse(row, { ...row, headline: "Overwrite" }).get(0)?.headline, row.headline);
});

test("a failed explanation keeps the original decision untouched", () => {
  assert.equal(readExplanations("not JSON", findings).size, 0);
  assert.equal(readExplanations('{"explanations":true}', findings).size, 0);
  assert.equal(findings[0]?.verdict, "match");
  assert.equal(findings[0]?.explanation, undefined);
});
