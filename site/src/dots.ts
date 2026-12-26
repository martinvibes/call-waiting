// Every recorded answer as one dot. Rows are versions, left to right is seconds.

import type { RecordedAnswer, Recordings } from "../../src/report/recorded";
import type { VersionName } from "../../src/versions";
import { byId, el, secs } from "./dom";
import { HOLD_S, LIMIT_S } from "./play";
import { callerName, type Pick } from "./race";

const ROWS: { version: VersionName; name: string; more?: string }[] = [
  { version: "two-calls", name: "Before" },
  { version: "one-call", name: "After the fix" },
  { version: "fast-model", name: "Faster AI", more: ", 2.5 times the price" },
];
type Dot = { version: VersionName; question: string; part: number; round: number; ready: number; acted: boolean; answer: RecordedAnswer; x: number; y: number };

/** What the reader is looking at, under the two buttons. */
const SHOWN: Record<string, string> = {
  all: "In about half of these the AI took an action, such as returning a payment. In the rest it only had to answer.",
  action: "Here the AI returned a payment, locked an account or recorded a scam report. In the old version, each of these needed a second AI call.",
};

const SVG = "http://www.w3.org/2000/svg";
function svg(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}
const late = (d: { ready: number }) => d.ready > HOLD_S;

export function makeChart(data: Recordings, onPick: (pick: Partial<Pick>) => void) {
  const all: Dot[] = data.calls.flatMap((c) =>
    c.answers.map((answer, part) => ({ version: c.version, question: c.question, part, round: c.round, ready: answer.ready ?? Infinity, acted: answer.steps.some((s) => s.kind === "action"), answer, x: 0, y: 0 })),
  );
  const maxS = Math.ceil(Math.max(...all.map((d) => d.ready)));
  const slowest = all.reduce((a, b) => (b.ready > a.ready ? b : a));
  const holder = byId("chart");
  const tip = el("div", { class: "tip", attrs: { role: "status" } });
  tip.hidden = true;
  let show = "all";
  let dots: Dot[] = [];
  let marks: SVGElement[] = [];
  let at = -1;

  const words = (d: Dot) => `${callerName(d.question)}${d.part ? ", second message" : ""}`;

  function point(i: number) {
    marks[at]?.classList.remove("on");
    at = i;
    const d = dots[i];
    tip.hidden = !d;
    if (!d) return;
    marks[i].classList.add("on");
    tip.replaceChildren(
      el("strong", { text: `${secs(d.ready)}${late(d) ? ", too late for the first screen" : ""}` }),
      el("span", { text: `${words(d)}. Round ${d.round}.` }),
      el("span", { text: `${d.answer.steps.filter((s) => s.kind === "model").length === 1 ? "One AI call" : "Two AI calls"}. Press to replay it.` }),
    );
    const w = holder.clientWidth;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(w - half, Math.max(half, d.x))}px`;
    tip.style.top = `${d.y}px`;
  }

  function choose(i: number) {
    const d = dots[i];
    if (!d) return;
    onPick({ question: d.question, part: d.part, round: d.round, ...(d.version === "two-calls" ? {} : { rival: d.version }) });
  }

  function draw() {
    byId("show-note").textContent = SHOWN[show];
    const width = holder.clientWidth;
    const small = width < 640;
    const R = small ? 4 : 5;
    const STEP = 2 * R + 1;
    const PAD = R + 2;
    const xOf = (s: number) => PAD + (s / maxS) * (width - 2 * PAD);
    const chosen = all.filter((d) => show === "all" || d.acted);
    const root = svg("svg", { width, class: "dots", tabindex: 0, role: "img", "aria-label": "Seconds until each answer was ready, one row for each version. Use the arrow keys to move between dots and Enter to replay a call. The same numbers are in the table below." }) as SVGSVGElement;
    const TOP = small ? 48 : 34;
    let y = TOP;
    dots = [];
    marks = [];
    const nodes: SVGElement[] = [];
    for (const row of ROWS) {
      const mine = chosen.filter((d) => d.version === row.version).sort((a, b) => a.ready - b.ready);
      // Dots that would touch are stacked upwards from the row's line.
      const stacks = new Map<number, number>();
      for (const d of mine) {
        const col = Math.round(xOf(d.ready) / STEP);
        const level = stacks.get(col) ?? 0;
        stacks.set(col, level + 1);
        d.x = col * STEP;
        d.y = level;
      }
      const height = Math.max(4, ...stacks.values()) * STEP;
      const missed = mine.filter(late).length;
      y += 30;
      nodes.push(svg("text", { x: 0, y, class: "row-name" }, `${row.name}${small ? "" : (row.more ?? "")}`));
      nodes.push(svg("text", { x: width, y, class: "row-count", "text-anchor": "end" }, `${missed} of ${mine.length} too late`));
      y += 12 + height;
      nodes.push(svg("line", { x1: 0, x2: width, y1: y, y2: y, class: "base" }));
      for (const d of mine) {
        d.y = y - R - 1 - d.y * STEP;
        const c = svg("circle", { cx: d.x, cy: d.y, r: R, class: late(d) ? "late" : "fine" });
        dots.push(d);
        marks.push(c);
        // The one far out on its own gets its reason written beside it.
        const start = d.answer.steps.find((s) => s.kind === "model")?.firstWord ?? 0;
        if (d === slowest && start > LIMIT_S) {
          for (const [i, line] of [`${secs(d.ready)}: the AI took ${secs(start)}`, "to say its first word"].entries()) nodes.push(svg("text", { x: d.x + R, y: d.y - 32 + i * 18, class: "ref-name", "text-anchor": "end" }, line));
        }
      }
      y += 10;
    }
    const lines: SVGElement[] = [];
    for (const [s, name, level] of [[HOLD_S, "7.5 s: holding screen goes out", 0], [LIMIT_S, "10 s: network limit", small ? 1 : 0]] as const) {
      const x = xOf(s);
      const ty = 14 + level * 18;
      lines.push(svg("line", { x1: x, x2: x, y1: ty + 6, y2: y, class: "ref" }));
      // Side by side when there is room. If not, one above the other, each starting at its own line.
      const before = !small && s === HOLD_S;
      lines.push(svg("text", { x: before ? x + 2 : x - 2, y: ty, class: "ref-name", "text-anchor": before ? "end" : "start" }, name));
    }
    y += 16;
    for (let s = 0; s <= maxS; s += 5) nodes.push(svg("text", { x: xOf(s), y, class: "tick", "text-anchor": s === 0 ? "start" : s + 5 > maxS ? "end" : "middle" }, `${s} s`));
    root.setAttribute("height", String(y + 6));
    root.append(...lines, ...nodes, ...marks);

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
    const correct = (v: VersionName) => `${data.calls.filter((c) => c.version === v && c.correct).length} of ${data.calls.filter((c) => c.version === v).length}`;
    const mine = (v: VersionName) => all.filter((d) => d.version === v);
    const lines: [string, (v: VersionName) => string][] = [
      ["Questions answered correctly", correct],
      ["Too late for the first screen (7.5 s)", (v) => count(mine(v), late)],
      ["The same, where the AI took an action", (v) => count(mine(v).filter((d) => d.acted), late)],
      ["Over the network limit (10 s)", (v) => count(mine(v), (d) => d.ready > LIMIT_S)],
      ["Middle answer", (v) => middle(mine(v))],
      ["Slowest answer", (v) => secs(Math.max(...mine(v).map((d) => d.ready)))],
      ["AI calls for 120 answers", (v) => String(mine(v).reduce((n, d) => n + d.answer.steps.filter((s) => s.kind === "model").length, 0))],
      ["List price per answer", (v) => `$${(mine(v).reduce((n, d) => n + d.answer.steps.reduce((m, s) => m + (s.cost ?? 0), 0), 0) / mine(v).length).toFixed(4)}`],
    ];
    const head = el("tr", {}, el("td"), ...ROWS.map((r) => el("th", { text: `${r.name}${r.more ?? ""}`, attrs: { scope: "col" } })));
    const body = lines.map(([name, of]) => el("tr", {}, el("th", { text: name, attrs: { scope: "row" } }), ...ROWS.map((r) => el("td", { text: of(r.version) }))));
    const summary = el("table", {}, el("caption", { text: "All ten rounds" }), el("thead", {}, head), el("tbody", {}, ...body));

    const rounds = [...new Set(all.map((d) => d.round))].sort((a, b) => a - b);
    const each = data.questions.flatMap((q) =>
      [0, 1].flatMap((part) =>
        ROWS.flatMap((r) => {
          const row = rounds.map((n) => all.find((d) => d.version === r.version && d.question === q.id && d.part === part && d.round === n));
          if (!row[0]) return [];
          return [el("tr", {}, el("th", { text: `${callerName(q.id)}${part ? ", second message" : ""}`, attrs: { scope: "row" } }), el("td", { text: r.name }), ...row.map((d) => el("td", { class: d && late(d) ? "late" : "", text: d ? `${d.ready.toFixed(1)}${late(d) ? " late" : ""}` : "" })))];
        }),
      ),
    );
    const detail = el("table", {}, el("caption", { text: "Seconds until each answer was ready, by round" }), el("thead", {}, el("tr", {}, el("th", { text: "Caller", attrs: { scope: "col" } }), el("th", { text: "Version", attrs: { scope: "col" } }), ...rounds.map((n) => el("th", { text: String(n), attrs: { scope: "col" } })))), el("tbody", {}, ...each));
    byId("table").replaceChildren(summary, detail);
  }

  for (const b of document.querySelectorAll<HTMLButtonElement>(".switch button")) {
    b.addEventListener("click", () => {
      show = b.dataset.show!;
      for (const other of document.querySelectorAll(".switch button")) other.setAttribute("aria-pressed", String(other === b));
      draw();
    });
  }
  new ResizeObserver(() => {
    if (holder.clientWidth !== Number(holder.querySelector("svg")?.getAttribute("width"))) draw();
  }).observe(holder);
  draw();
  table();
}
