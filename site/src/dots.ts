// Every recorded answer as one dot, under the same sky as the stage. Rows are
// versions, left to right is seconds, so an answer that came too late sits in the dark.

import type { RecordedAnswer, RecordedStep, Recordings } from "../../src/report/recorded";
import type { VersionName } from "../../src/versions";
import { byId, el, secs } from "./dom";
import { NAMES, callerName, type Pick } from "./names";
import { HOLD_S, LIMIT_S } from "./play";
import { skyAt } from "./sky";

const ROWS: VersionName[] = ["two-calls", "one-call", "one-call-low"];
/** The picture ends here. Anything later sits at the edge with its time written beside it. */
const MAX_S = 14.5;
type Dot = { version: VersionName; question: string; part: number; round: number; ready: number; acted: boolean; answer: RecordedAnswer; x: number; y: number };

const SVG = "http://www.w3.org/2000/svg";
function svg(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}
const late = (d: { ready: number }) => d.ready > HOLD_S;
const waits = (d: Dot) => d.answer.steps.filter((s) => s.kind === "model");

export function makeChart(data: Recordings, onPick: (pick: Partial<Pick>) => void) {
  const all: Dot[] = data.calls.flatMap((c) =>
    c.answers.map((answer, part) => ({ version: c.version, question: c.question, part, round: c.round, ready: answer.ready, acted: answer.steps.some((s) => s.kind === "action"), answer, x: 0, y: 0 })),
  );
  const holder = byId("chart");
  const tip = el("div", { class: "tip", attrs: { role: "status" } });
  tip.hidden = true;
  let dots: Dot[] = [];
  let marks: SVGElement[] = [];
  let at = -1;

  function point(i: number) {
    marks[at]?.classList.remove("on");
    at = i;
    const d = dots[i];
    tip.hidden = !d;
    if (!d) return;
    marks[i].classList.add("on");
    tip.replaceChildren(
      el("strong", { text: `${secs(d.ready)}${late(d) ? ", too late for the first screen" : ""}` }),
      el("span", { text: `${callerName(d.question)}${d.part ? ", second message" : ""}. Round ${d.round}.` }),
      el("span", { text: `${["", "One AI call", "Two AI calls", "Three AI calls"][waits(d).length]}. Press to replay it.` }),
    );
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(holder.clientWidth - half, Math.max(half, d.x))}px`;
    tip.style.top = `${d.y}px`;
  }

  function choose(i: number) {
    const d = dots[i];
    if (d) onPick({ question: d.question, part: d.part, round: d.round, ...(d.version === "two-calls" ? {} : { rival: d.version }) });
  }

  function draw() {
    const width = holder.clientWidth;
    const small = width < 640;
    const R = small ? 3 : 5;
    const STEP = 2 * R + 1;
    const SIDE = small ? 14 : 32;
    const xOf = (s: number) => SIDE + (Math.min(s, MAX_S) / MAX_S) * (width - 2 * SIDE);
    const root = svg("svg", { width, class: "dots", tabindex: 0, role: "img", "aria-label": "Seconds until each answer was ready, one row for each version. Use the arrow keys to move between dots and Enter to replay a call. The same numbers are in the table below." }) as SVGSVGElement;
    const nodes: SVGElement[] = [];
    dots = [];
    marks = [];

    let y = small ? 52 : 58;
    for (const version of ROWS) {
      const mine = all.filter((d) => d.version === version).sort((a, b) => a.ready - b.ready);
      // Dots that would touch are stacked upwards from the row's line.
      const stacks = new Map<number, number>();
      for (const d of mine) {
        const col = Math.round(xOf(d.ready) / STEP);
        const level = stacks.get(col) ?? 0;
        stacks.set(col, level + 1);
        d.x = col * STEP;
        d.y = level;
      }
      // The names sit beside the pile, so the row is as high as the pile or the name.
      const height = Math.max(small ? 9 : 6, ...stacks.values()) * STEP;
      y += height + (small ? 26 : 30);
      const missed = mine.filter(late).length;
      const nameY = small ? y - height - 8 : y - 14;
      nodes.push(svg("text", { x: SIDE, y: nameY, class: "row-name" }, NAMES[version]));
      // A very late dot sits where the count would be, so the count moves up.
      const countY = !small && mine.some((d) => xOf(d.ready) > width - SIDE - 90) ? nameY - 14 : nameY;
      nodes.push(svg("text", { x: width - SIDE, y: countY, class: "row-count", "text-anchor": "end" }, `${missed} late`));
      nodes.push(svg("line", { x1: 0, x2: width, y1: y, y2: y, class: "base" }));
      for (const d of mine) {
        d.y = y - R - 2 - d.y * STEP;
        dots.push(d);
        marks.push(svg("circle", { cx: d.x, cy: d.y, r: R, class: late(d) ? "late" : "fine" }));
        if (d.ready > MAX_S) nodes.push(svg("text", { x: d.x - R - 6, y: d.y + 5, class: "far", "text-anchor": "end" }, secs(d.ready)));
      }
    }
    y += small ? 26 : 32;
    for (const s of [0, 5, 10]) nodes.push(svg("text", { x: xOf(s), y, class: s < LIMIT_S ? "tick" : "tick dark", "text-anchor": s ? "middle" : "start" }, `${s} s`));
    const height = y + 18;
    root.setAttribute("height", String(height));

    // The sky, one colour for every quarter of a second.
    const fade = svg("linearGradient", { id: "day", gradientUnits: "userSpaceOnUse", x1: xOf(0), x2: xOf(MAX_S), y1: 0, y2: 0 });
    for (let s = 0; s <= MAX_S; s += 0.25) fade.append(svg("stop", { offset: s / MAX_S, "stop-color": skyAt(s).sky }));
    const defs = svg("defs", {});
    defs.append(fade);
    const lines: SVGElement[] = [];
    for (const [s, name, cls, anchor] of [[HOLD_S, small ? "7.5 s: hold" : "7.5 s: holding screen", "ref", "end"], [LIMIT_S, small ? "10 s: limit" : "10 s: network limit", "ref dark", "start"]] as const) {
      lines.push(svg("line", { x1: xOf(s), x2: xOf(s), y1: small ? 34 : 40, y2: y - (small ? 26 : 32), class: cls }));
      lines.push(svg("text", { x: xOf(s), y: small ? 26 : 30, class: cls === "ref" ? "ref-name" : "ref-name light", "text-anchor": anchor === "end" ? "end" : small ? "middle" : "start" }, name));
    }
    root.append(defs, svg("rect", { width, height, rx: small ? 18 : 28, fill: "url(#day)" }), ...lines, ...nodes, ...marks);

    const nearest = (e: PointerEvent | MouseEvent) => {
      const box = root.getBoundingClientRect();
      const [px, py] = [e.clientX - box.left, e.clientY - box.top];
      let best = -1;
      let far = 16;
      dots.forEach((d, i) => {
        const dist = Math.hypot(d.x - px, d.y - py);
        if (dist < far) [best, far] = [i, dist];
      });
      return best;
    };
    root.addEventListener("pointermove", (e) => point(nearest(e)));
    root.addEventListener("pointerleave", () => point(-1));
    root.addEventListener("blur", () => point(-1));
    root.addEventListener("click", (e) => choose(nearest(e)));
    root.addEventListener("keydown", (e) => {
      const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: dots.length - 1 }[e.key];
      if (next !== undefined) {
        e.preventDefault();
        point(Math.min(dots.length - 1, Math.max(0, next)));
      } else if (e.key === "Enter") choose(at);
    });
    at = -1;
    tip.hidden = true;
    holder.replaceChildren(root, tip);
  }

  function table() {
    const count = (list: Dot[], test: (d: Dot) => boolean) => `${list.filter(test).length} of ${list.length}`;
    const middle = (list: Dot[]) => secs([...list].sort((a, b) => a.ready - b.ready)[Math.ceil(list.length / 2) - 1].ready);
    const perAnswer = (v: VersionName, of: (s: RecordedStep) => number) => `$${(mine(v).reduce((n, d) => n + waits(d).reduce((m, s) => m + of(s), 0), 0) / mine(v).length).toFixed(4)}`;
    const correct = (v: VersionName) => `${data.calls.filter((c) => c.version === v && c.correct).length} of ${data.calls.filter((c) => c.version === v).length}`;
    const mine = (v: VersionName) => all.filter((d) => d.version === v);
    const lines: [string, (v: VersionName) => string][] = [
      ["Questions answered correctly", correct],
      ["Too late for the first screen (7.5 s)", (v) => count(mine(v), late)],
      ["The same, where the AI took an action", (v) => count(mine(v).filter((d) => d.acted), late)],
      ["Over the network limit (10 s)", (v) => count(mine(v), (d) => d.ready > LIMIT_S)],
      ["Middle answer", (v) => middle(mine(v))],
      ["Slowest answer", (v) => secs(Math.max(...mine(v).map((d) => d.ready)))],
      ["AI calls", (v) => String(mine(v).reduce((n, d) => n + waits(d).length, 0))],
      ["List price per answer", (v) => perAnswer(v, (s) => s.cost ?? 0)],
    ];
    const head = el("tr", {}, el("td"), ...ROWS.map((v) => el("th", { text: NAMES[v], attrs: { scope: "col" } })));
    const body = lines.map(([name, of]) => el("tr", {}, el("th", { text: name, attrs: { scope: "row" } }), ...ROWS.map((v) => el("td", { text: of(v) }))));
    const summary = el("table", {}, el("caption", { text: "All nine rounds" }), el("thead", {}, head), el("tbody", {}, ...body));

    const rounds = [...new Set(all.map((d) => d.round))].sort((a, b) => a - b);
    const each = data.questions.flatMap((q) =>
      [0, 1].flatMap((part) =>
        ROWS.flatMap((v) => {
          const row = rounds.map((n) => all.find((d) => d.version === v && d.question === q.id && d.part === part && d.round === n));
          if (!row[0]) return [];
          return [el("tr", {}, el("th", { text: `${callerName(q.id)}${part ? ", second message" : ""}`, attrs: { scope: "row" } }), el("td", { text: NAMES[v] }), ...row.map((d) => el("td", { class: d && late(d) ? "late" : "", text: d ? `${d.ready.toFixed(1)}${late(d) ? " late" : ""}` : "" })))];
        }),
      ),
    );
    const detail = el("table", {}, el("caption", { text: "Seconds until each answer was ready, by round" }), el("thead", {}, el("tr", {}, el("th", { text: "Caller", attrs: { scope: "col" } }), el("th", { text: "Version", attrs: { scope: "col" } }), ...rounds.map((n) => el("th", { text: String(n), attrs: { scope: "col" } })))), el("tbody", {}, ...each));
    byId("table").replaceChildren(summary, detail);
  }

  new ResizeObserver(() => {
    if (holder.clientWidth !== Number(holder.querySelector("svg")?.getAttribute("width"))) draw();
  }).observe(holder);
  draw();
  table();
}
