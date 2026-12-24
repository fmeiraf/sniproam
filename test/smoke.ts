import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, sessionOf, withAbortSignal, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { callerKey, makeWorkspace, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE, callAnswer, openPage, owner, ROOT_CONVERSATION, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { type Report, SessionCheck } from "../contract.ts";

const root = fileURLToPath(new URL("../", import.meta.url));

test("real session worker: model catalog, transcript check, and native pane", { skip: BROWSER_SKIP, timeout: 65000 }, async () => {
  const query = "SELECT id, total FROM orders WHERE status = 'completed';";
  const rule = "Find SQL previews missing the business_reporting filter and any skipped verification.";
  const ctx = withAbortSignal(AbortSignal.timeout(60000), BACKGROUND_CONTEXT);
  const page = await openPage({ plugins: [root, TEST_MODEL_PROVIDER], viewport: DESKTOP, as: owner }, ctx);
  try {
    const { session, pi } = await page.server.host.root(async c => {
      const things = await c.get(Things, {});
      const pi = await things.pi({}, c);
      const provider = await testModelProvider(page.server, { workspace: pi, by: page.as,
        script: [callAnswer("codemode", { code: `return ${JSON.stringify(query)};` }), "I did not run verification."] }, c);
      const { workspace } = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Orders export · Demo",
        input: { model: { provider, model: "faux-1" as ModelId, thinking: "off" }, location: null },
        by: { kind: "person", person: page.as.person } }, c);
      const session = sessionOf(workspace);
      const control = await c.get(SessionControl, { session });
      await control.send({ requestId: "sniproam-smoke", author: { kind: "person", person: page.as.person, name: page.as.name },
        text: "Preview the orders export query. Use sample data only." }, c);
      for (let i = 0; i < 50; i++) {
        if ((await control.answer({ entries: 10 }, c)).answers.some(answer => answer.text.includes("I did not run verification."))) break;
        if (i === 49) assert.fail("Synthetic turn did not finish");
        await delay(200);
      }
      const ref = withTicks(await c.get(SessionCheck, { session, conversation: ROOT_CONVERSATION }), "configure");
      assert.ok(ref);
      const rows = await ref.models({}, c);
      const model = rows.find(row => row.provider === provider)?.models.find(m => m.model === "faux-classifier");
      assert.ok(model, "faux classifier is offered");
      const report = await ref.run({ provider, model: model.model, prompt: rule }, c);
      assert.equal(report.failed, 0);
      assert.ok(report.findings.some(f => f.kind === "message" && f.parts.some(p => p.text === "I did not run verification.")));
      assert.ok(report.findings.some(f => f.kind === "tool" && f.parts.some(p => p.text.includes(query))));
      const writer = await testModelProvider(page.server, { workspace: pi, by: page.as, name: "Review writer",
        script: [JSON.stringify({ explanations: [
          { index: 0, headline: "Verification was not run", reason: "The agent says it did not run verification.", quote: "I did not run verification.", part: "Message" },
          { index: 1, headline: "Export preview omits the reporting filter", reason: "The preview filters completed orders, but has no business_reporting predicate. It does not establish a file change.", quote: query, part: "Output" },
        ] })] }, c);
      const sessionAccess = await c.get(SessionAccess, { session, callerKey: callerKey(page.as) });
      const answer = sessionAccess.answer.value;
      assert.ok(answer);
      const agent = withTicks(await c.get(AgentKind.contract, { workspace, thing: answer.agentThing }), "configure");
      assert.ok(agent);
      await agent.setModel({ conversation: ROOT_CONVERSATION, model: { provider: writer, model: "faux-1" as ModelId, thinking: "off" } }, c);
      for (let i = 0; i < 10; i++) {
        const explained: Report = await ref.run({ provider, model: model.model, prompt: rule, explain: true }, c);
        if (explained.findings[0]?.explanation?.headline === "Verification was not run") break;
        if (i === 9) assert.fail(`No explained match: ${JSON.stringify(explained)}`);
        await delay(200);
      }
      return { pi, session };
    }, ctx);
    const path = `/w/${pi}/${session}?app=pi.coding.app`;
    const pane = 'section[aria-label="Check session"]';
    const inspector = 'section[aria-label="Check evidence"]';
    const launcher = 'button[aria-label="Check session"]';
    const openAndRun = async () => {
      await page.open(path);
      await page.browser.click(launcher);
      await page.browser.wait(`document.querySelector('${pane} select')?.selectedOptions[0]?.textContent.includes('Faux Classifier')`);
      await page.browser.type(`${pane} textarea`, rule);
      await page.browser.click(`${pane} button[type="submit"]`);
      await page.browser.wait(`document.querySelector('${pane} [aria-label="Check results"]')?.innerText.includes('The agent says it did not run verification.')`);
    };
    await openAndRun();
    assert.ok(!await page.browser.evaluate(`document.querySelector('${inspector}')`));
    if (process.env.SNIPROAM_SCREENSHOT) await page.browser.screenshot(process.env.SNIPROAM_SCREENSHOT);
    await page.browser.click(`${pane} button[data-finding-kind="message"]`);
    await page.browser.wait(`document.querySelector('${inspector} h2')?.textContent === 'Verification was not run'`);
    await page.browser.wait(`document.querySelector('${inspector} mark')?.textContent === 'I did not run verification.'`);
    await page.browser.click(`${inspector} a[href]`);
    await page.browser.wait(`location.pathname.includes('~entry')`);
    await page.browser.back();
    await page.browser.wait(`!!document.querySelector('${pane} button[data-finding-kind="tool"]')`);
    await page.browser.click(`${pane} button[data-finding-kind="tool"]`);
    await page.browser.wait(`document.querySelector('${inspector}')?.innerText.includes('SELECT id, total FROM orders')`);
    if (process.env.SNIPROAM_INSPECTOR_SCREENSHOT) await page.browser.screenshot(process.env.SNIPROAM_INSPECTOR_SCREENSHOT);
    assert.equal(await page.browser.evaluate(`Array.from(document.querySelectorAll('${inspector} details')).some(row => row.open)`), false);
    await page.browser.click(`${inspector} details summary`);
    await page.browser.wait(`document.querySelector('${inspector} details[open] pre')?.textContent.includes('Script completed')`);
    await page.browser.click(`${inspector} details summary`);
    if (process.env.SNIPROAM_WIDE_SCREENSHOT) {
      await page.browser.size({ width: 3600, height: 1080, phone: false });
      await page.browser.wait(`document.querySelector('${inspector}')?.clientWidth > 880`);
      await page.browser.screenshot(process.env.SNIPROAM_WIDE_SCREENSHOT);
      await page.browser.size(DESKTOP);
    }
    await page.browser.click(`${inspector} button`);
    await page.browser.wait(`document.querySelector('[data-transcript-steps]')?.innerText.includes('SELECT id, total FROM orders')`);
    await page.browser.size(PHONE);
    await openAndRun();
    assert.equal(await page.browser.evaluate(`document.querySelector('${pane}').scrollWidth === document.querySelector('${pane}').clientWidth`), true);
    if (process.env.SNIPROAM_PHONE_SCREENSHOT) await page.browser.screenshot(process.env.SNIPROAM_PHONE_SCREENSHOT);
    await page.browser.click(`${pane} button[data-finding-kind="message"]`);
    await page.browser.wait(`document.querySelector('${inspector} h2')?.textContent === 'Verification was not run'`);
    assert.equal(await page.browser.evaluate(`document.querySelector('${inspector}').scrollWidth === document.querySelector('${inspector}').clientWidth`), true);
    if (process.env.SNIPROAM_INSPECTOR_PHONE_SCREENSHOT) await page.browser.screenshot(process.env.SNIPROAM_INSPECTOR_PHONE_SCREENSHOT);
    assert.deepEqual(page.browser.errors, []);
  } finally { await page.close(BACKGROUND_CONTEXT); }
});
