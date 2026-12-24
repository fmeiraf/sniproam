import { contribute, defineFacet, invalid, PluginError, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, defineExtension, defineTask } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { TypedModels } from "@earendil-works/pi-roam/v1/worker/providers";
import { type CheckInput, type Report, SessionCheck } from "./contract.ts";
import { collectEvidence, ENTRY_LIMIT, question, verdictOf } from "./evidence.ts";
import { EXPLAIN_LIMIT, EXPLAIN_SYSTEM, explanationInput, readExplanations } from "./explain.ts";
import { sniproam } from "./plugin.ts";

const BATCH = 4;

export default defineFacet((host) => {
  let judge: ReturnType<typeof defineTask<CheckInput, { phase: "judge" }, Report>> | undefined;
  contribute(host, sniproam.id("runtime"), part => {
    const typed = part.registry(TypedModels);
    const settings = part.registry(SessionSettings);
    // The worker uses the session's own model registry and credentials. A Durable task
    // gives the check its own execution context without sending anything to the chat agent.
    const Judge = defineTask<CheckInput, { phase: "judge" }, Report>({
      name: sniproam.id("judge"),
      version: 1,
      initial: () => ({ phase: "judge" }),
      phases: {
        judge: async (task, runtime, ctx) => {
          const access = typed.value;
          if (!access) throw new Error("The session's decision models are not ready.");
          const model = await access.model(task.input.provider, task.input.model, "classifier", ctx);
          const page = await runtime.entries({ order: "descending" }, ENTRY_LIMIT, undefined, ctx);
          const { items, skipped, clipped } = collectEvidence([...page.items].reverse());
          const findings: Report["findings"] = [];
          let failed = 0;
          const deadline = AbortSignal.any([runtime.signal, AbortSignal.timeout(55000)]);
          for (let offset = 0; offset < items.length; offset += BATCH) {
            const batch = items.slice(offset, offset + BATCH);
            if (deadline.aborted) { failed += items.length - offset; break; }
            const candidates = batch.map(({ kind, title, nested, parts }, index) => ({ index, kind, title, nested: nested === true, parts }));
            const questions = Object.fromEntries(batch.map((_, index) => [`item_${index}`, question(task.input.prompt, index)]));
            try {
              const response = await runtime.models.classify(model, { state: { candidates }, questions }, { signal: deadline });
              for (const [index, item] of batch.entries()) {
                const verdict = response.stopReason === "stop" ? verdictOf(response.answers[`item_${index}`]) : undefined;
                if (verdict === undefined) failed++;
                else if (verdict !== "no_match") findings.push({ ...item, verdict });
              }
            } catch {
              failed += batch.length;
            }
          }
          let explanationModel: string | undefined;
          if (task.input.explain && findings.length && !runtime.signal.aborted) {
            // A separate writing pass with the conversation's configured chat model.
            // It gets only matched excerpts, no history or tools, and cannot change verdicts.
            try {
              const configured = settings.value;
              const key = conversationKey(runtime.conversationId);
              const choice = configured?.known ? configured.conversations.get(key)?.model ?? (key === configured.main ? configured.model : null) : null;
              const inherited = choice ? undefined : (await runtime.agent(ctx)).model;
              const model = choice ? runtime.models.getModel(choice.provider, choice.model) : inherited && runtime.models.getModel(inherited.provider, inherited.modelId);
              const eligible = findings.filter(item => item.parts.length > 0)
                .sort((a, b) => Number(b.verdict === "match") - Number(a.verdict === "match"))
                .slice(0, EXPLAIN_LIMIT);
              if (model && eligible.length) {
                explanationModel = model.name;
                const response = await runtime.models.completeSimple(model, {
                  systemPrompt: EXPLAIN_SYSTEM,
                  messages: [{ role: "user", content: explanationInput(task.input.prompt, eligible), timestamp: Date.now() }],
                }, { maxTokens: 1800, signal: AbortSignal.any([runtime.signal, AbortSignal.timeout(18000)]) });
                if (response.stopReason === "stop") {
                  const text = response.content.flatMap(block => block.type === "text" ? [block.text] : []).join("");
                  for (const [index, explanation] of readExplanations(text, eligible)) {
                    eligible[index]!.explanation = explanation;
                  }
                }
              }
            } catch { /* Keep decisions usable even if the writing pass fails. */ }
          }
          const report = { entries: page.items.length, older: page.next !== undefined,
            scanned: items.length - failed, skipped, clipped, failed, findings, ...(explanationModel ? { explanationModel } : {}) };
          await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: report } }), ctx);
        },
      },
      abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
    });
    judge = Judge;
    part.contribute(HarnessPlugins, [defineExtension({ name: sniproam.id("tasks"), tasks: [Judge] })]);
  });
  let running = false;
  host.serve(SessionCheck, ({ conversation }, _principal, _admitted, object) => {
    const harness = object.registry(SessionHarness);
    const typed = object.registry(TypedModels);
    return {
      models: async (_args, ctx) => {
        const open = await until(harness, value => value !== undefined, ctx);
        await open!.ready(ctx);
        const access = typed.value;
        if (!access) throw new PluginError(sniproam.id("no-models"), "Decision models aren't ready yet.");
        return access.list("classifier", undefined, ctx);
      },
      run: async (input, request) => {
        if (!input.prompt.trim()) throw invalid("args", "Write a rule for the check.");
        if (running) throw new PluginError(sniproam.id("busy"), "Another check is running in this session.");
        running = true;
        try {
          const signal = request.abortSignal ? AbortSignal.any([request.abortSignal, AbortSignal.timeout(85000)]) : AbortSignal.timeout(85000);
          const ctx = withAbortSignal(signal, request);
          const open = await until(harness, value => value !== undefined, ctx);
          await open!.ready(ctx);
          const selected = await open!.durable.conversation(conversationId(conversation), ctx);
          if (!selected) throw invalid("args", "That conversation is no longer available.");
          const task = judge;
          if (!task) throw new PluginError(sniproam.id("not-ready"), "The check worker is not ready yet.");
          const id = await selected.commit(tx => tx.createTask(task, { ...input, prompt: input.prompt.trim() }, {
            ownership: { kind: "conversation" }, background: true, abandonOnRestart: true,
          }), ctx);
          let outcome;
          try { outcome = (await open!.durable.waitForTask(id, ctx)).state.outcome; }
          catch (error) {
            await open!.durable.abortTask(id, withAbortSignal(AbortSignal.timeout(8000), request)).catch(() => {});
            throw error;
          }
          if (outcome.status !== "completed") throw new PluginError(sniproam.id("failed"), "The check didn't finish. Try again or choose another decision model.");
          return outcome.result;
        } finally { running = false; }
      },
    };
  }, { admit: admitBySessionAccess(SessionCheck) });
});
