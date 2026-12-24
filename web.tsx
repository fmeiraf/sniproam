import { Button, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, Translations, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { TypedProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { ChatBubbleIcon, ChevronRightIcon, CloseIcon, SearchIcon, TerminalIcon, plugin as webPlugin, type Held, useAction, useComponent, useHeld, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type ComposerButtonProps, SessionParts, sidePart, type SidePartProps, StepsPane, TranscriptEntryLink, type TranscriptEntryLinkProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useId, useRef, useState } from "react";
import { citationWindow } from "./citation.ts";
import { type Report, SessionCheck } from "./contract.ts";
import { ENTRY_LIMIT, evidencePreview, ITEM_LIMIT } from "./evidence.ts";
import { messages } from "./messages.ts";
import { sniproam } from "./plugin.ts";
import styles from "./check.module.css";

const web = webPlugin(sniproam.name);
const Inspector = web.sidePart<undefined>("pane");
const EXAMPLE = "Find SQL changes that should apply the business_reporting filter but don’t.";
type Target = { session: SessionId; conversation: ConversationKey };
type Result = { report: Report; prompt: string; model: string };
type Finding = Report["findings"][number];
const Shelf = web.pageSlot<{ open: boolean; prompt: string; explain: boolean; result?: Result; selected?: string }>("shelf", {
  initial: { open: false, prompt: "", explain: true },
});
const targetKey = ({ session, conversation }: Target) => `${session}/${conversation}`;

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  composerPart(self, { slot: "controls", part: sniproam.id("launch"), component: ComposerLaunch });
  composerPart(self, { slot: "below", part: sniproam.id("inline"), component: ComposerShelf });
  self.contribute(SessionParts, [sidePart({ token: Inspector, title: messages.message("evidence"),
    icon: SearchIcon, component: EvidencePane, opens: "open" })]);
});

function ComposerLaunch({ where }: ComposerButtonProps) {
  return where.session && where.conversation ? <Launch session={where.session} conversation={where.conversation} /> : null;
}
function ComposerShelf({ where, focus }: ComposerButtonProps) {
  return where.session && where.conversation ? <Inline key={`${where.session}/${where.conversation}`}
    session={where.session} conversation={where.conversation} returnFocus={focus} /> : null;
}
function Launch(target: Target) {
  const [shelf, setShelf] = usePageSlot(Shelf, targetKey(target));
  return <button className={styles.launch} type="button" aria-label="Check session" aria-expanded={shelf.open}
    title="Check session" onClick={() => setShelf(previous => ({ ...previous, open: !previous.open }))}>
    <SearchIcon /><span>Check</span>
  </button>;
}

function Inline({ returnFocus, ...target }: Target & { returnFocus: () => void }) {
  const [shelf, setShelf] = usePageSlot(Shelf, targetKey(target));
  const hold = useHeld(SessionCheck, shelf.open ? target : undefined, []);
  if (!shelf.open) return null;
  function close() {
    setShelf(previous => ({ ...previous, open: false }));
    returnFocus();
  }
  return <section className={styles.shelf} aria-label="Check session" onKeyDown={event => {
    if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); close(); }
  }}>
    <header className={styles.shelfHead}>
      <h2><SearchIcon />Check session</h2>
      <span>Current conversation</span>
      <button className={styles.close} type="button" aria-label="Close check" title="Close check" onClick={close}><CloseIcon /></button>
    </header>
    {hold.kind === "loading" ? <p className={styles.status} role="status">Connecting to the session…</p> :
      hold.kind === "failed" ? <p className={styles.error} role="alert">{hold.error}</p> :
      hold.kind !== "ready" || !hold.held.can.configure ? <p className={styles.status}>You need session Editor access to run a check.</p> :
      <Check held={hold.held} {...target} />}
  </section>;
}

function Check({ held, ...target }: Target & { held: Held<typeof SessionCheck> }) {
  const [shelf, setShelf] = usePageSlot(Shelf, targetKey(target));
  const [models, setModels] = useState<TypedProviderRows[]>([]);
  const [selected, setSelected] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const catalog = useAction(held);
  const { overlap } = catalog;
  const run = useAction(held);
  const side = useSessionSide();
  const allowed = held.can.configure;
  const field = useId();
  const select = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Don't raise a touch keyboard merely because the hold finished opening.
    if (matchMedia("(pointer: fine)").matches) input.current?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    if (allowed) void overlap(ctx => allowed.models({}, ctx)).then(answer => {
      if (!active) return;
      if (answer.kind === "done") {
        const rows = answer.value;
        setModels(rows);
        const preferred = rows.find(row => row.providerName === "TypeSafe" && row.models.some(model => model.model === "jev-latest"));
        const provider = preferred ?? rows.find(row => row.models.length > 0);
        const model = preferred?.models.find(model => model.model === "jev-latest") ?? provider?.models[0];
        setSelected(provider && model ? `${provider.provider}/${model.model}` : "");
      }
      setLoaded(true);
    });
    return () => { active = false; };
  }, [allowed, overlap, reload]);
  const options = models.flatMap(row => row.models.map(model => ({ key: `${row.provider}/${model.model}`,
    provider: row.provider, model: model.model, label: `${model.name} · ${row.name}` })));
  const choice = options.find(option => option.key === selected);
  const result = shelf.result;
  return <>
    <form className={styles.form} onSubmit={event => {
      event.preventDefault();
      event.stopPropagation();
      const rule = shelf.prompt.trim();
      if (!rule || !choice || !allowed || run.pending) return;
      void run.run(ctx => allowed.run({ prompt: rule, provider: choice.provider, model: choice.model, explain: shelf.explain !== false }, ctx)).then(answer => {
        if (answer.kind === "done") setShelf(previous => ({ ...previous, selected: undefined,
          result: { report: answer.value, prompt: rule, model: choice.label } }));
      });
    }}>
      <label className={styles.srOnly} htmlFor={field}>What should I look for?</label>
      <TextArea ref={input} id={field} rows={2} maxLength={1000} placeholder={EXAMPLE} value={shelf.prompt}
        onChange={event => { const prompt = event.currentTarget.value; setShelf(previous => ({ ...previous, prompt })); }} disabled={run.pending}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.form?.requestSubmit();
        }} />
      <div className={styles.controls}>
        <label className={styles.srOnly} htmlFor={select}>Decision model</label>
        <select id={select} value={selected} onChange={event => setSelected(event.target.value)} disabled={!options.length || run.pending}>
          {!options.length && <option value="">{loaded ? "No model loaded" : "Loading models…"}</option>}
          {options.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
        </select>
        <Button type="submit" disabled={!shelf.prompt.trim() || !choice || run.pending}>{run.pending ? "Checking…" : "Run check"}</Button>
      </div>
      {loaded && !options.length && <p className={styles.status} role={catalog.error ? "alert" : undefined}>
        {catalog.error ?? "No decision model is available to this session."}{" "}
        <button type="button" className={styles.link} onClick={() => { setLoaded(false); setReload(value => value + 1); }}>Reload models</button>
      </p>}
      <label className={styles.explainOption}>
        <input type="checkbox" checked={shelf.explain !== false} disabled={run.pending}
          onChange={event => { const explain = event.currentTarget.checked; setShelf(previous => ({ ...previous, explain })); }} />
        <span>Explain matches <span className={styles.hint}>· uses this session’s chat model</span></span>
      </label>
      {!result && !run.pending && <p className={styles.hint}>Excerpts go to the decision model and, for explanations, to this session’s chat model.</p>}
    </form>
    {run.pending && <p role="status" className={styles.status}>Checking recent messages and tool steps…</p>}
    {run.error && <p role="alert" className={styles.error}>{run.error}</p>}
    {!run.pending && result && <Results result={result} selected={shelf.selected} onInspect={side && (key => {
      setShelf(previous => ({ ...previous, selected: key }));
      side.open(Inspector);
    })} target={target} />}
  </>;
}

function Results({ result: { report, prompt, model }, selected, onInspect, target }: {
  result: Result; selected?: string; onInspect?: (key: string) => void; target: Target;
}) {
  const matches = report.findings.filter(finding => finding.verdict === "match");
  const unclear = report.findings.filter(finding => finding.verdict === "unclear");
  const headline = report.scanned ? (matches.length ? `${matches.length} ${matches.length === 1 ? "match" : "matches"}` : "No matches in scanned evidence") :
    report.failed ? "The model didn’t return decisions" : "No agent messages or tool steps to check";
  const partial = report.older || report.skipped > 0 || report.clipped > 0 || report.failed > 0;
  const row = (finding: Finding) => <ResultRow key={finding.key} finding={finding} selected={selected === finding.key} onInspect={onInspect} target={target} />;
  return <section className={styles.results} aria-label="Check results">
    <header className={styles.resultHead}>
      <h3 role="status">{headline}</h3>
      <span>{report.scanned} checked{partial ? " · partial coverage" : ""}</span>
    </header>
    <div className={styles.resultScroll}>
      {matches.map(row)}
      {unclear.length > 0 && <details className={styles.unclear} open={matches.length === 0}>
        <summary>{unclear.length} need{unclear.length === 1 ? "s" : ""} more context</summary>
        {unclear.map(row)}
      </details>}
    </div>
    <details className={styles.coverage}>
      <summary>What was checked</summary>
      <p className={styles.rule}>{prompt}</p>
      <p className={styles.hint}>{model} · {report.scanned} items judged from {report.entries} entries.{report.explanationModel ? ` Explanations: ${report.explanationModel}.` : ""} Limit: {ITEM_LIMIT} items from {ENTRY_LIMIT} recent entries.
        {report.older && " Older entries weren’t scanned."}{report.skipped > 0 && ` ${report.skipped} eligible items skipped.`}
        {report.clipped > 0 && ` ${report.clipped} excerpts shortened.`}{report.failed > 0 && ` ${report.failed} items got no decision.`}</p>
    </details>
  </section>;
}

function ResultRow({ finding, selected, onInspect, target }: { finding: Finding; selected: boolean; onInspect?: (key: string) => void; target: Target }) {
  const preview = evidencePreview(finding);
  const Icon = finding.kind === "message" ? ChatBubbleIcon : TerminalIcon;
  const explanation = finding.explanation;
  const contents = <><span className={styles.resultIcon}><Icon /></span><span className={styles.rowBody}>
    <span className={explanation || finding.kind === "message" ? styles.lead : styles.mono}>{explanation?.headline ?? preview.lead}</span>
    <span className={styles.why}>{explanation?.reason ?? (finding.verdict === "match" ? "Flagged by the decision model · no explanation available" : "No grounded explanation available")}</span>
    <span className={styles.source}>{preview.source}{finding.nested ? " · nested call" : ""}{finding.kind === "tool" && explanation && preview.lead ? ` · ${preview.lead}` : ""}</span>
  </span></>;
  return onInspect ? <button type="button" className={styles.row} data-selected={selected || undefined} data-finding-kind={finding.kind}
    aria-pressed={selected} onClick={() => onInspect(finding.key)}>{contents}<ChevronRightIcon className={styles.arrow} /></button> :
    <div className={styles.row}>{contents}<SourceAction finding={finding} {...target} /></div>;
}

function EvidencePane({ session, conversation }: SidePartProps<undefined>) {
  const target = { session, conversation };
  const [shelf] = usePageSlot(Shelf, targetKey(target));
  const hold = useHeld(SessionCheck, target, []);
  const finding = hold.kind === "ready" && hold.held.can.configure ? shelf.result?.report.findings.find(item => item.key === shelf.selected) : undefined;
  return <section className={styles.pane} aria-label="Check evidence">
    {!finding ? <p role="status">{hold.kind === "loading" ? "Connecting to the session…" : "Choose a result from Check in the chat."}</p> :
      <Evidence key={finding.key} finding={finding} {...target} />}
  </section>;
}
function Evidence({ finding, ...target }: Target & { finding: Finding }) {
  const preview = evidencePreview(finding);
  const explanation = finding.explanation;
  const cited = explanation && finding.parts.find(part => part.label === explanation.part);
  const focus = cited && explanation ? citationWindow(cited.text, explanation.quote) : undefined;
  const first = cited ?? finding.parts[0];
  const unclear = finding.verdict === "unclear";
  const Icon = finding.kind === "message" ? ChatBubbleIcon : TerminalIcon;
  const raw = first ? [first, ...finding.parts.filter(part => part !== first)] : [];
  return <article className={styles.inspect} data-verdict={finding.verdict}>
    <header className={styles.inspectHead}>
      <h2>{explanation?.headline ?? preview.lead}</h2>
      <span className={styles.outcome}>{unclear ? "Needs more context" : "Match"}</span>
    </header>
    <div className={styles.inspectGrid}>
      <div className={styles.interpretation}>
        <h3>{unclear ? "What’s uncertain" : "Why it matched"}</h3>
        <p>{explanation?.reason ?? "No grounded explanation is available. Review the capture before relying on this result."}</p>
        <SourceAction finding={finding} {...target} prominent />
      </div>
      <section aria-label="Evidence capture" className={styles.capture}>
        <figure className={styles.proof}>
          <figcaption>
            <span className={styles.proofLabel}><Icon />{focus && cited ? `Cited ${cited.label.toLowerCase()}` : "Captured evidence"}</span>
            <span className={styles.proofSource}>{preview.source}{finding.nested ? " · nested call" : ""}</span>
          </figcaption>
          {focus ? <ProofText prose={cited?.label === "Message"}>
            {focus.trimmedBefore && <span aria-hidden="true">…</span>}{focus.before}<mark>{focus.quote}</mark>{focus.after}{focus.trimmedAfter && <span aria-hidden="true">…</span>}
          </ProofText> : first ? <ProofText prose={first.label === "Message"}>{first.text.slice(0, 240)}{first.text.length > 240 ? "…" : ""}</ProofText> :
            <p className={styles.noCapture}>No input or output text was retained for this call.</p>}
        </figure>
        {raw.length > 0 && <div className={styles.raw} aria-label="Captured context">
          {raw.map(part => <details key={part.label} className={styles.captureDetail}>
            <summary><ChevronRightIcon /><span>{`Show captured ${part.label.toLowerCase()}`}</span><span className={styles.captureMeta}>{part.clipped ? "Shortened capture" : part === cited ? "Contains citation" : ""}</span></summary>
            <ProofText prose={part.label === "Message"} raw>{part.text}</ProofText>
          </details>)}
        </div>}
      </section>
    </div>
  </article>;
}
function ProofText({ prose, raw, children }: { prose: boolean; raw?: boolean; children: import("react").ReactNode }) {
  const Body = prose ? "blockquote" : "pre";
  return <Body className={raw ? styles.rawText : styles.proofText}>{children}</Body>;
}
function SourceAction({ finding, session, conversation, prominent }: Target & { finding: Finding; prominent?: boolean }) {
  const side = useSessionSide();
  const EntryLink = useComponent(TranscriptEntryLink);
  const step = finding.step;
  const className = prominent ? styles.openSource : styles.link;
  return step && side ? <button type="button" className={className} onClick={() => side.open(StepsPane, { conversation, run: step, step })}>
    {finding.nested ? "Open parent tool step" : "Open tool step"}{prominent && <ChevronRightIcon />}
  </button> : finding.kind === "message" && EntryLink ? <EntryLink session={session} conversation={conversation}
    entry={finding.entry as TranscriptEntryLinkProps["entry"]}>{href => <a className={className} href={href}>Open message{prominent && <ChevronRightIcon />}</a>}</EntryLink> : null;
}
