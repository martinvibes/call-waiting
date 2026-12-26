// "Is your agent doing this too?" The check itself is src/check/echo.ts, the same
// code the command line tool uses. It runs in this page and sends nothing anywhere.

import { checkSpans, readTrace, type CheckedCall, type Report } from "../../src/check/echo";
import { byId, el, secs } from "./dom";

const SAMPLES = [
  { file: "slow", name: "Our help line, before" },
  { file: "fixed", name: "Our help line, after" },
  { file: "repeat", name: "A lookup that found nothing" },
  { file: "shop", name: "An ordinary shop agent" },
];

const WORDS: Record<CheckedCall["verdict"], { name: string; bad?: boolean }> = {
  echo: { name: "Only copied", bad: true },
  repeat: { name: "Nothing new", bad: true },
  maybe: { name: "Worth a look" },
  needed: { name: "Needed" },
  again: { name: "Asked again" },
  first: { name: "First call" },
  "no text": { name: "Cannot tell" },
};

/** The reply, with every copied value marked where it appears. */
function marked(reply: string, values: string[]): HTMLElement {
  const p = el("p", { class: "reply" });
  const safe = values.filter(Boolean).sort((a, b) => b.length - a.length).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!safe.length) return el("p", { class: "reply", text: reply });
  const cut = new RegExp(`(?<![\\p{L}\\p{N}])(${safe.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  let from = 0;
  for (const m of reply.matchAll(cut)) {
    p.append(reply.slice(from, m.index), el("mark", { text: m[0] }));
    from = m.index + m[0].length;
  }
  p.append(reply.slice(from));
  return p;
}

function summary(r: Report): string {
  const bad = r.calls.filter((c) => WORDS[c.verdict].bad);
  const unreadable = r.calls.filter((c) => c.verdict === "no text").length;
  const n = r.calls.length;
  if (!n) return "There are no AI calls in this trace.";
  if (bad.length) return `${secs(r.echoSeconds)} of ${secs(r.runSeconds)} went on ${bad.length === 1 ? "a call" : `${bad.length} calls`} that told the user nothing new.`;
  if (unreadable) return "This trace does not hold the messages, so there is nothing to compare. Turn on recording of inputs and outputs in your Sentry setup, then try a new trace.";
  if (r.calls.some((c) => c.verdict === "maybe")) return "No clear waste, but one call is worth a look.";
  return n === 1 ? "One AI call, and it was the first. Nothing to remove." : `${n} AI calls, and none of them only copied. Nothing to remove.`;
}

function show(r: Report): HTMLElement[] {
  const longest = Math.max(...r.calls.map((c) => c.seconds));
  const rows = r.calls.map((c, i) => {
    const word = WORDS[c.verdict];
    const bar = el("span", { class: "bar" });
    bar.style.width = `${Math.max(2, (100 * c.seconds) / longest)}%`;
    const item = el(
      "li",
      { class: word.bad ? "bad" : "" },
      el("div", { class: "line" }, el("strong", { text: `Call ${i + 1}: ${word.name.toLowerCase()}` }), el("span", { text: secs(c.seconds) })),
      el("div", { class: "track" }, bar),
      el("p", { text: c.why }),
    );
    if (c.reply && c.verdict !== "first") item.append(marked(c.reply.replace(/^(CON|END)\s+/, ""), c.copied.map((x) => x.value)));
    return item;
  });
  return [el("h3", { text: summary(r) }), el("ol", {}, ...rows)];
}

export function makeChecker() {
  const input = byId<HTMLTextAreaElement>("trace");
  const out = byId("verdict");
  const buttons: HTMLButtonElement[] = [];

  function check(text: string) {
    try {
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(text.trim() ? "This is not complete JSON. Copy the whole output of the command, from the first { to the last }." : "Paste a trace first, or try one of the examples.");
      }
      out.replaceChildren(...show(checkSpans(readTrace(json))));
    } catch (err) {
      out.replaceChildren(el("p", { class: "wrong", text: err instanceof Error ? err.message : String(err) }));
    }
  }
  const mark = (on?: HTMLButtonElement) => buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === on)));

  async function sample(file: string, button: HTMLButtonElement) {
    mark(button);
    const res = await fetch(`./traces/${file}.json`);
    if (!res.ok) {
      out.replaceChildren(el("p", { class: "wrong", text: "This example did not load. Reload the page to try again." }));
      return;
    }
    const text = await res.text();
    input.value = text;
    check(text);
  }

  for (const s of SAMPLES) {
    const b = el("button", { text: s.name, attrs: { type: "button", "aria-pressed": "false" } });
    b.addEventListener("click", () => void sample(s.file, b));
    buttons.push(b);
  }
  byId("samples").append(...buttons);
  byId("run-check").addEventListener("click", () => {
    mark();
    check(input.value);
  });
  byId<HTMLInputElement>("trace-file").addEventListener("change", async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    mark();
    input.value = await file.text();
    check(input.value);
  });
  // The same check as one file, served next to this page.
  byId("whole").textContent = `curl -O ${new URL("check.mjs", document.baseURI.split("#")[0])}\nnode check.mjs your-org/your-project`;
  void sample("slow", buttons[0]);
}
