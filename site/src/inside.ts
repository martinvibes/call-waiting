// Under the ground: where the time went in the call on the stage. Two lines of
// time, and the two replies with the copied parts or the blanks marked.

import type { RecordedAnswer } from "../../src/report/recorded";
import type { VersionName } from "../../src/versions";
import { byId, el, marked, secs } from "./dom";
import { NAMES } from "./names";
import { LIMIT_S, bare, blocksAt, copyCall, refusedScreen, stepsInWords } from "./play";

export function makeInside() {
  const title = byId("inside-title");
  const lanes = byId("lanes");
  const slips = byId("slips");
  const ledgers = byId("ledgers");

  function lane(name: string, a: RecordedAnswer, scale: number) {
    const track = el("div", { class: "track" });
    for (const b of blocksAt(a, Infinity)) {
      const words = b.copy ? "Copying" : `AI call ${b.n}`;
      const took = secs(b.to - b.from);
      const bar = el("div", { class: `bar ${b.copy ? "copy" : ""}`, attrs: { title: `${words}: ${took}` } }, el("p", {}, el("span", { text: words }), el("span", { text: took })));
      bar.style.left = `${(100 * b.from) / scale}%`;
      bar.style.width = `${(100 * (b.to - b.from)) / scale}%`;
      track.append(bar);
    }
    return el("div", { class: "lane" }, el("span", { class: "lane-name", text: name }), track);
  }

  const inWords = (a: RecordedAnswer) => blocksAt(a, Infinity).map((b) => `AI call ${b.n}${b.copy ? ", only copying" : ""}, ${secs(b.to - b.from)}`).join("; ");

  /** One reply as the phone showed it, with a line about it. */
  const slip = (words: string, screen: HTMLElement) => el("figure", { class: "slip" }, el("figcaption", { text: words }), screen);

  function blanks(template: string): HTMLElement {
    const p = el("p");
    for (const bit of template.split(/(\{\w+\})/)) p.append(/^\{\w+\}$/.test(bit) ? el("mark", { class: "blank", text: bit === "{REF}" ? "reference" : "hours" }) : bit);
    return p;
  }

  function reply(a: RecordedAnswer, who: string): HTMLElement {
    const refused = refusedScreen(a);
    if (refused) return slip("Our own check refused this screen. It did not know that “no ever” is Pidgin for “never”, and took the warning for a question. It knows now.", marked(bare(refused).replace("{REF}", a.steps.find((s) => s.reference)?.reference ?? ""), refused.match(/No (ever )?share[^.]*/g) ?? []));
    const copy = copyCall(a);
    const words = bare(a.screens.at(-1)!.text);
    const template = stepsInWords(a).find((s) => s.prepared)?.prepared;
    if (template) return slip("Now the AI writes the reply in its first call and leaves blanks. Our code fills them in.", blanks(template));
    if (copy?.copied.length) return slip(`Marked: all that the second call added. Our own code had made ${copy.copied.length > 1 ? "both" : "it"} a moment before.`, marked(words, copy.copied));
    if (copy) return slip("The second call had nothing new to add. The lookup had found nothing.", el("p", { text: words }));
    return slip(`${who} called the AI once here. No action was needed, so there was nothing to copy.`, el("p", { text: words }));
  }

  function ledger(version: VersionName, a: RecordedAnswer) {
    const list = el("ol");
    for (const s of stepsInWords(a)) {
      list.append(el("li", { class: s.copy ? "copy" : "" }, el("p", { text: s.text }), el("span", { text: s.seconds < 0.05 ? "no wait" : secs(s.seconds) })));
    }
    return el("article", {}, el("h3", { text: NAMES[version] }), list, el("p", { class: "trace", text: `Sentry trace ${a.trace}` }));
  }

  function heading(before: RecordedAnswer, after: RecordedAnswer): string {
    if (refusedScreen(after)) return "This time our own check was the slow part";
    const copy = copyCall(before);
    if (copy) return `${copy.seconds.toFixed(1)} of those ${before.ready.toFixed(1)} seconds went on ${copy.copied.length ? "copying" : "saying nothing new"}`;
    return "One AI call each time, so nothing to remove";
  }

  return (before: RecordedAnswer, after: RecordedAnswer, rival: VersionName) => {
    title.textContent = heading(before, after);
    const scale = Math.max(11, Math.ceil(Math.max(before.ready, after.ready) + 0.3));
    lanes.style.setProperty("--limit", String(LIMIT_S / scale));
    lanes.replaceChildren(lane(NAMES["two-calls"], before, scale), lane(NAMES[rival], after, scale), el("p", { class: "sunset" }, el("span", { text: "10 s" })));
    lanes.setAttribute("aria-label", `${NAMES["two-calls"]}: ${inWords(before)}. ${NAMES[rival]}: ${inWords(after)}.`);
    slips.replaceChildren(reply(before, "The old version"), reply(after, "The new version"));
    ledgers.replaceChildren(ledger("two-calls", before), ledger(rival, after));
  };
}
