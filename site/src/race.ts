// The two phones and the two black stripes. Everything on screen is worked out
// from the recording and one number: the seconds since the caller pressed send.

import type { RecordedAnswer, RecordedCall, Recordings } from "../../src/report/recorded";
import type { VersionName } from "../../src/versions";
import { byId, el, secs } from "./dom";
import { makePhone } from "./phone";
import { HOLD_S, LIMIT_S, bare, blocksAt, copyCall, listOf, phoneAt, seenAt, stepsInWords, wasHeld, whySlower } from "./play";

export type Pick = { question: string; part: number; round: number; rival: VersionName };

const CALLERS: Record<string, string> = {
  NG01: "Told N45,000 was sent. Nothing came",
  NG02: "Told N45,000 was sent. It was",
  NG03: "Told N50,000 was sent. N5,000 came",
  NG04: "Told money was sent. Still pending",
  NG05: "Already gave away a one-time code",
  NG06: "Types their PIN",
  NG07: "Number has no account",
  NG08: "Asks for a loan",
  NG09: "Reports a scam number",
  NG10: "Two payments of the same amount",
};
export const callerName = (question: string) => CALLERS[question] ?? question;

const NAMES: Record<VersionName, { name: string; subject: string; note: string }> = {
  "two-calls": { name: "Before", subject: "The old version", note: "often calls the AI twice" },
  "one-call": { name: "After the fix", subject: "The fix", note: "calls the AI once" },
  "fast-model": { name: "Faster AI", subject: "The faster AI", note: "often twice, 2.5× the price" },
};
/** How long the caller's finger stays on the key, in seconds. */
const PRESS_S = 0.5;

export function makeRace(data: Recordings) {
  const find = (version: VersionName, p: Pick) => data.calls.find((c) => c.version === version && c.question === p.question && c.round === p.round) as RecordedCall;
  const parts = new Map(data.questions.map((q) => [q.id, Math.max(...data.calls.filter((c) => c.question === q.id).map((c) => c.answers.length))]));
  const rounds = [...new Set(data.calls.map((c) => c.round))].sort((a, b) => a - b);

  // ---------- the pieces of the page ----------
  const caller = byId<HTMLSelectElement>("caller");
  const round = byId<HTMLSelectElement>("round");
  const rival = byId<HTMLSelectElement>("rival");
  const play = byId<HTMLButtonElement>("play");
  const skip = byId<HTMLButtonElement>("skip");
  const result = byId("result");
  for (const q of data.questions) {
    for (let part = 0; part < parts.get(q.id)!; part++) {
      const which = parts.get(q.id)! > 1 ? ["first message", "second message"][part] : "";
      caller.append(el("option", { text: which ? `${callerName(q.id)} (${which})` : callerName(q.id), attrs: { value: `${q.id}.${part}` } }));
    }
  }
  for (const r of rounds) round.append(el("option", { text: `${r} of ${rounds.length}`, attrs: { value: String(r) } }));

  const phones = { before: makePhone("before"), after: makePhone("after") };
  byId("phones").append(phones.before.root, phones.after.root);

  const makeStripe = (side: string) => {
    const name = el("span", { class: "stripe-name" });
    const lane = el("div", { class: "lane" });
    const time = el("span", { class: "stripe-time" });
    return { name, lane, time, root: el("div", { class: "stripe", attrs: { "data-side": side } }, el("div", { class: "wrap grid" }, name, lane, time)) };
  };
  const stripes = { before: makeStripe("before"), after: makeStripe("after") };
  const mark = (cls: string, at: string, what: string) => el("span", { class: `mark ${cls}` }, el("strong", { text: at }), el("span", { text: what }));
  const body = byId("stripes");
  body.append(
    stripes.before.root,
    stripes.after.root,
    el("div", { class: "wrap grid marks" }, el("span", { class: "stripe-name" }), el("div", { class: "lane" }, mark("hold", "7.5 s", "holding screen"), mark("limit", "10 s", "network limit"))),
  );

  // The first call on the page is a slow one, so the page says so.
  const waits = data.calls.filter((c) => c.version === "two-calls").flatMap((c) => c.answers.map((a) => a.ready ?? seenAt(a)));
  const usual = secs(waits.sort((a, b) => a - b)[Math.ceil(waits.length / 2) - 1]);
  const note = byId("note");
  note.textContent = `A recorded call at its real speed. We start with a slow one: half of the old answers were ready within ${usual}.`;

  // ---------- drawing ----------
  let picked: Pick = { question: "NG03", part: 0, round: 4, rival: "one-call" };
  let pair: { before: RecordedAnswer; after: RecordedAnswer };
  let scale = 12;
  let frame = 0;

  function drawStripe(side: "before" | "after", a: RecordedAnswer, t: number) {
    const s = stripes[side];
    const blocks = blocksAt(a, t);
    blocks.forEach((b, i) => {
      let node = s.lane.children[i] as HTMLElement | undefined;
      if (!node) {
        node = el("div", { class: "block" }, el("span", { class: "long" }), el("span", { class: "mid", text: "Only copied" }), el("span", { class: "short" }));
        s.lane.append(node);
      }
      node.classList.toggle("copy", b.copy);
      node.style.left = `${(100 * b.from) / scale}%`;
      node.style.width = `${(100 * (b.to - b.from)) / scale}%`;
      node.children[0].textContent = b.copy ? `AI call ${b.n}: only copied` : `AI call ${b.n}`;
      node.children[2].textContent = String(b.n);
    });
    while (s.lane.children.length > blocks.length) s.lane.lastElementChild!.remove();
    s.time.textContent = secs(Math.min(t, seenAt(a)));
    s.root.classList.toggle("done", t >= seenAt(a));
  }

  const end = () => Math.max(seenAt(pair.before), seenAt(pair.after));

  function draw(t: number) {
    for (const side of ["before", "after"] as const) {
      const a = pair[side];
      phones[side].show(phoneAt(a, t), a.pressed.some((p) => t >= p && t < p + PRESS_S));
      drawStripe(side, a, t);
    }
  }

  function tell() {
    const { before, after } = pair;
    const one = (a: RecordedAnswer) => `on the phone after ${secs(seenAt(a))}${wasHeld(a) ? ", behind a holding screen" : ", on the first screen"}`;
    const copy = copyCall(before);
    const lines = [`Before: ${one(before)}. ${NAMES[picked.rival].name}: ${one(after)}.`];
    if (copy) lines.push(copy.copied.length ? `The second AI call took ${secs(copy.seconds)}, and all it added was copied: ${listOf(copy.copied)}.` : `The second AI call took ${secs(copy.seconds)} and had nothing new to say.`);
    const lost = whySlower(before, after);
    if (lost) lines.push(`${NAMES[picked.rival].subject} was slower here. ${lost}`);
    result.textContent = lines.join(" ");
  }

  function ledger(version: VersionName, a: RecordedAnswer, trace: string) {
    const { name } = NAMES[version];
    const list = el("ol");
    for (const s of stepsInWords(a)) {
      const item = el("li", { class: `${s.who}${s.copy ? " copy" : ""}` }, el("p", { text: s.text }), el("span", { class: "took", text: s.seconds < 0.05 ? "no wait" : secs(s.seconds) }));
      if (s.prepared) {
        const shown = el("p", { class: "blanks" });
        for (const bit of s.prepared.split(/(\{\w+\})/)) shown.append(/^\{\w+\}$/.test(bit) ? el("mark", { text: bit === "{REF}" ? "reference" : "hours" }) : bit);
        item.append(shown);
      }
      list.append(item);
    }
    const total = el("p", { class: "total" }, el("span", { text: "Answer ready after" }), el("strong", { text: secs(a.ready ?? seenAt(a)) }));
    return el("article", { attrs: { "data-version": version } }, el("h3", { text: name }), list, total, el("p", { class: "trace", text: `Sentry trace ${trace}` }));
  }

  function inside() {
    const { before, after } = pair;
    byId("inside-intro").textContent = `The caller typed: “${before.say}”. These are the steps in the two Sentry traces, with how long each one kept the caller waiting.`;
    byId("ledgers").replaceChildren(ledger("two-calls", before, before.trace), ledger(picked.rival, after, after.trace));
  }

  // ---------- picking and playing ----------
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    play.textContent = "Play this call";
    skip.hidden = true;
    note.hidden = false;
  }

  /** Shows the call as it ended. */
  function finish() {
    stop();
    draw(end());
    tell();
  }

  function pick(next: Partial<Pick>) {
    picked = { ...picked, ...next };
    const before = find("two-calls", picked);
    const after = find(picked.rival, picked);
    pair = { before: before.answers[picked.part], after: after.answers[picked.part] };
    scale = Math.max(12, Math.ceil(end() + 0.5));
    caller.value = `${picked.question}.${picked.part}`;
    round.value = String(picked.round);
    rival.value = picked.rival;
    phones.before.title(NAMES["two-calls"].name, NAMES["two-calls"].note);
    phones.after.title(NAMES[picked.rival].name, NAMES[picked.rival].note);
    stripes.before.name.textContent = NAMES["two-calls"].name;
    stripes.after.name.textContent = NAMES[picked.rival].name;
    body.style.setProperty("--hold", `${(100 * HOLD_S) / scale}%`);
    body.style.setProperty("--limit", `${(100 * LIMIT_S) / scale}%`);
    inside();
    finish();
    history.replaceState(null, "", `#call=${picked.question}.${picked.part + 1}.${picked.round}${picked.rival === "one-call" ? "" : `.${picked.rival}`}`);
  }

  function start() {
    stop();
    result.textContent = "";
    play.textContent = "Start again";
    skip.hidden = false;
    note.hidden = true;
    const last = (version: VersionName) => (picked.part ? bare(find(version, picked).answers[0].screens.at(-1)!.text) : undefined);
    phones.before.typed(pair.before.say, last("two-calls"));
    phones.after.typed(pair.after.say, last(picked.rival));
    for (const side of ["before", "after"] as const) drawStripe(side, pair[side], 0);
    // A moment to read what the caller typed. It is not part of the wait.
    const sendAt = performance.now() + 1400;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = (now: number) => {
      const t = (now - sendAt) / 1000;
      if (t >= end()) return finish();
      // With reduced motion the stripes move once a second instead of gliding.
      if (t >= 0) draw(calm ? Math.floor(t) : t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  byId<HTMLFormElement>("race").addEventListener("submit", (e) => {
    e.preventDefault();
    start();
  });
  skip.addEventListener("click", finish);
  /** The visitor chose this one, so it is no longer "a slow one to start". */
  const choose = (next: Partial<Pick>) => {
    note.textContent = "A recorded call at its real speed.";
    pick(next);
  };
  caller.addEventListener("change", () => {
    const [question, part] = caller.value.split(".");
    choose({ question, part: Number(part) });
  });
  round.addEventListener("change", () => choose({ round: Number(round.value) }));
  rival.addEventListener("change", () => choose({ rival: rival.value as VersionName }));

  // A link can point at one call: #call=NG03.1.4
  const link = /^#call=(NG\d\d)\.(\d)\.(\d+)(?:\.(fast-model))?$/.exec(location.hash);
  if (link && parts.has(link[1]) && Number(link[2]) <= parts.get(link[1])! && rounds.includes(Number(link[3]))) {
    choose({ question: link[1], part: Number(link[2]) - 1, round: Number(link[3]), rival: (link[4] as VersionName) ?? "one-call" });
  } else pick({});

  return { choose, start };
}
