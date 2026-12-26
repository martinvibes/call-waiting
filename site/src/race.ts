// The stage: one recorded call on two phones, each under its own sky. Everything
// on it is worked out from the recording and one number: the seconds since the
// caller pressed send.

import type { RecordedAnswer, RecordedCall, Recordings } from "../../src/report/recorded";
import type { VersionName } from "../../src/versions";
import { byId, el, secs } from "./dom";
import { makeInside } from "./inside";
import { ABOUT, NAMES, type Pick } from "./names";
import { makePhone } from "./phone";
import { bare, blocksAt, inShort, phoneAt, seenAt, whySlower } from "./play";
import { skyAt } from "./sky";

/** "Next caller" goes through all ten, always in the round the page opens with. */
const ORDER = ["NG03", "NG02", "NG09", "NG06", "NG10", "NG05", "NG01", "NG04", "NG07", "NG08"];
const BEST: VersionName = "one-call-low";
const FIRST: Pick = { question: "NG03", part: 0, round: 28, rival: BEST };

/** How long the caller's finger stays on the key, in seconds. */
const PRESS_S = 0.5;
/** Time to read what the caller typed while the sun comes up. It is not part of the wait. */
const READ_MS = 1500;

const SIDES = ["before", "after"] as const;

export function makeRace(data: Recordings) {
  const find = (version: VersionName, p: Pick) => data.calls.find((c) => c.version === version && c.question === p.question && c.round === p.round) as RecordedCall;
  const parts = new Map(data.questions.map((q) => [q.id, Math.max(...data.calls.filter((c) => c.question === q.id).map((c) => c.answers.length))]));
  const rounds = new Set(data.calls.map((c) => c.round));
  const versions = new Set<string>(data.calls.map((c) => c.version));

  // ---------- the pieces of the stage ----------
  const stage = byId("stage");
  const play = byId<HTMLButtonElement>("play");
  const playName = byId("play-name");
  const skip = byId<HTMLButtonElement>("skip");
  const note = byId("note");
  const result = byId("result");
  const drawInside = makeInside();

  const makeHalf = (side: (typeof SIDES)[number]) => {
    const phone = makePhone();
    const clock = el("p", { class: "clock", attrs: { "aria-hidden": "true" } });
    const name = el("h3");
    const said = el("p");
    const stars = el("div", { class: "stars" });
    const root = el(
      "section",
      { class: "half", attrs: { "data-side": side } },
      el("div", { class: "sky", attrs: { "aria-hidden": "true" } }, stars, el("div", { class: "sun" })),
      clock,
      phone.root,
      el("div", { class: "said" }, name, said),
    );
    return { root, phone, clock, name, said };
  };
  const halves = { before: makeHalf("before"), after: makeHalf("after") };
  byId("halves").append(halves.before.root, halves.after.root);

  // ---------- drawing ----------
  let picked = FIRST;
  let pair: { before: RecordedAnswer; after: RecordedAnswer };
  let frame = 0;
  let ended = false;

  function paint(side: (typeof SIDES)[number], t: number) {
    const { root, clock } = halves[side];
    const s = skyAt(t);
    root.style.setProperty("--sky", s.sky);
    root.style.setProperty("--sun", s.sun);
    root.style.setProperty("--sink", s.sink.toFixed(4));
    root.style.setProperty("--night", s.night.toFixed(3));
    root.classList.toggle("dark", s.night > 0.4);
    clock.textContent = t.toFixed(1);
  }

  const say = (side: (typeof SIDES)[number], words: string, again = false) => {
    const { said } = halves[side];
    if (said.textContent !== words) said.textContent = words;
    said.classList.toggle("again", again);
  };

  const end = () => Math.max(seenAt(pair.before), seenAt(pair.after));

  function draw(t: number, calm = false) {
    for (const side of SIDES) {
      const a = pair[side];
      const until = Math.min(t, seenAt(a));
      paint(side, calm && until < seenAt(a) ? Math.floor(until) : until);
      halves[side].phone.show(phoneAt(a, t), a.pressed.some((p) => t >= p && t < p + PRESS_S));
      halves[side].root.classList.toggle("answered", t >= seenAt(a));
      const now = blocksAt(a, t).at(-1);
      if (t >= seenAt(a)) say(side, inShort(a));
      else say(side, now && now.n > 1 ? "Asking the AI again" : "Asking the AI", Boolean(now?.copy));
    }
  }

  // ---------- picking and playing ----------
  const lastScreen = (version: VersionName) => (picked.part ? bare(find(version, picked).answers[0].screens.at(-1)!.text) : undefined);

  /** Noon, with the caller's words typed and not sent yet. */
  function noon(state: "rest" | "run") {
    cancelAnimationFrame(frame);
    stage.dataset.state = state;
    ended = false;
    for (const side of SIDES) {
      paint(side, 0);
      halves[side].root.classList.remove("answered");
      halves[side].phone.typed(pair[side].say, lastScreen(side === "before" ? "two-calls" : picked.rival));
    }
    say("before", ABOUT["two-calls"]);
    say("after", ABOUT[picked.rival]);
  }

  function finish() {
    cancelAnimationFrame(frame);
    draw(end());
    ended = true;
    const lost = whySlower(pair.before, pair.after);
    if (lost) say("after", `Slower this time. ${lost}`);
    stage.dataset.state = "done";
    playName.textContent = "Next caller";
    skip.textContent = "Play again";
    skip.hidden = false;
    result.textContent = SIDES.map((side) => `${halves[side].name.textContent}: answered after ${secs(seenAt(pair[side]))}. ${halves[side].said.textContent}`).join(" ");
  }

  function start() {
    noon("run");
    result.textContent = "";
    note.hidden = true;
    skip.textContent = "Skip to the end";
    skip.hidden = false;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sendAt = performance.now() + READ_MS;
    const tick = (now: number) => {
      const t = (now - sendAt) / 1000;
      if (t >= end()) return finish();
      // While the sun is still on its way up, the page's own transition moves it.
      stage.classList.toggle("timed", t >= 0);
      // With reduced motion the sky changes once a second instead of gliding.
      if (t >= 0) draw(t, calm);
      frame = requestAnimationFrame(tick);
    };
    stage.classList.remove("timed");
    frame = requestAnimationFrame(tick);
  }

  /** `link: false` leaves the address bar alone, for the call the page opens with. */
  function choose(next: Partial<Pick>, link = true) {
    picked = { ...picked, rival: BEST, ...next };
    pair = { before: find("two-calls", picked).answers[picked.part], after: find(picked.rival, picked).answers[picked.part] };
    halves.before.name.textContent = NAMES["two-calls"];
    halves.after.name.textContent = NAMES[picked.rival];
    drawInside(pair.before, pair.after, picked.rival);
    noon("rest");
    const { question, part, round, rival } = picked;
    const opening = question === FIRST.question && part === FIRST.part && round === FIRST.round && rival === FIRST.rival;
    note.textContent = opening ? "A real recorded call, one of the 16 that came too late" : "A real recorded call";
    if (link) history.replaceState(null, "", `#call=${picked.question}.${picked.part + 1}.${picked.round}${picked.rival === BEST ? "" : `.${picked.rival}`}`);
  }

  byId<HTMLFormElement>("race").addEventListener("submit", (e) => {
    e.preventDefault();
    if (ended) {
      const question = ORDER[(ORDER.indexOf(picked.question) + 1) % ORDER.length];
      // A caller who sent two messages: the second one is where the AI had to act.
      choose({ question, part: parts.get(question)! - 1, round: FIRST.round });
    }
    start();
  });
  skip.addEventListener("click", () => {
    if (!ended) return finish();
    start();
    play.focus({ preventScroll: true });
  });

  // A link can point at one call: #call=NG03.1.4
  const link = /^#call=(NG\d\d)\.(\d)\.(\d+)(?:\.([a-z-]+))?$/.exec(location.hash);
  const rival = link?.[4] ?? BEST;
  if (link && Number(link[2]) >= 1 && Number(link[2]) <= (parts.get(link[1]) ?? 0) && rounds.has(Number(link[3])) && versions.has(rival) && rival !== "two-calls") {
    choose({ question: link[1], part: Number(link[2]) - 1, round: Number(link[3]), rival: rival as VersionName });
    stage.scrollIntoView();
  } else choose(FIRST, false);

  return { choose, start };
}
