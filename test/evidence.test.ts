import assert from "node:assert/strict";
import test from "node:test";
import { collectEvidence, evidencePreview, ITEM_LIMIT, PART_LIMIT, question, verdictOf } from "../evidence.ts";

const text = (text: string) => ({ type: "text", text });
const assistant = (id: number, ...content: unknown[]) => ({ id, kind: "pi.assistant", model: [{ role: "assistant", content }] });
const call = (id: string, name: string, input = {}) => ({ type: "toolCall", id, name, arguments: input });
const result = (id: number, toolCallId: string, toolName: string, output: string, details?: object) => ({
  id, kind: "pi.tool-result", model: [{ role: "toolResult", toolCallId, toolName, content: [text(output)], details }],
});

test("captures an answer and pairs tool arguments and result exactly once", () => {
  const { items } = collectEvidence([
    assistant(1, call("a", "edit", { path: "orders.sql" })),
    result(2, "a", "edit", "Edited 1 query"),
    assistant(3, text("Verification did not run."), { type: "thinking", thinking: "private thinking" }),
  ]);
  assert.deepEqual(items.map(({ key, step }) => ({ key, step })), [{ key: "message:3", step: undefined }, { key: "tool:2:a", step: "a" }]);
  assert.equal(items[0]?.parts[0]?.text, "Verification did not run.");
  assert.deepEqual(items[1]?.parts.map(part => part.label), ["Input", "Output"]);
  assert.match(items[1]?.parts[0]?.text ?? "", /orders\.sql/);
  assert.equal(items[1]?.parts[1]?.text, "Edited 1 query");
  assert.doesNotMatch(JSON.stringify(items), /private thinking/);
});

test("can point at a result whose original call is outside the window", () => {
  const { items } = collectEvidence([result(100, "older", "read", "Query present")]);
  assert.equal(items[0]?.step, "older");
  assert.deepEqual(items[0]?.parts.map(part => part.label), ["Output"]);
});

test("preserves nested call input and links to the parent; never fabricates nested output", () => {
  const { items } = collectEvidence([
    assistant(1, call("script", "codemode", { code: "run()" })),
    result(2, "script", "codemode", "script finished", { calls: [{ id: 1, name: "edit", args: '{"path":"report.sql"}', status: "ok" }] }),
  ]);
  const nested = items.find(item => item.nested);
  assert.equal(nested?.step, "script");
  assert.equal(nested?.title, "edit");
  assert.deepEqual(nested?.parts, [{ label: "Input", text: '{"path":"report.sql"}', clipped: false }]);
});

test("filters other entries and reports limits without claiming older evidence was checked", () => {
  const reports = Array.from({ length: ITEM_LIMIT + 3 }, (_, i) => assistant(i + 1, text("x".repeat(PART_LIMIT + 5))));
  const { items, skipped, clipped } = collectEvidence([
    null, { id: 1000, kind: "pi.user", model: [{ role: "user", content: [text("unscanned")] }] }, ...reports,
  ]);
  assert.equal(items.length, ITEM_LIMIT);
  assert.equal(skipped, 3);
  assert.equal(clipped, ITEM_LIMIT);
  assert.equal(items[0]?.parts[0]?.text.length, PART_LIMIT);
});

test("a failed or malformed model answer cannot be treated as a negative verdict", () => {
  assert.equal(verdictOf({ type: "choice", choice: "match" }), "match");
  assert.equal(verdictOf({ type: "choice", choice: "unclear" }), "unclear");
  assert.equal(verdictOf({ type: "choice", choice: "no_match" }), "no_match");
  for (const invalid of [undefined, {}, { type: "choice", choice: "perhaps" }, { type: "bool", probability: 1 }]) {
    assert.equal(verdictOf(invalid), undefined);
  }
  assert.match(question("Find missing filters", 3).instructions, /candidate 3[\s\S]*Find missing filters/);
});


test("previews lead with the captured quote or file and retain the tool as secondary context", () => {
  const { items } = collectEvidence([
    assistant(1, call("edit", "edit", { path: "reports/export.sql", newText: "SELECT id FROM orders;" })),
    assistant(2, text("Verification did not run.\nThe fixture is not configured.")),
  ]);
  assert.deepEqual(evidencePreview(items[0]!), { lead: "Verification did not run.", detail: undefined, source: "Agent message" });
  assert.deepEqual(evidencePreview(items[1]!), { lead: "reports/export.sql", detail: "SELECT id FROM orders;", source: "edit" });
});
