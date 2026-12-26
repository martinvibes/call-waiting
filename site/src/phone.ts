// One basic phone: a small green screen and a keypad.

import { el } from "./dom";
import type { PhoneView } from "./play";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

export type Phone = {
  root: HTMLElement;
  /** Before the call: what the phone showed last, and the words the caller has typed. */
  typed(words: string, last?: string): void;
  show(view: PhoneView, pressing: boolean): void;
};

export function makePhone(): Phone {
  const text = el("p", { class: "lcd-text" });
  const left = el("span");
  const right = el("span");
  const lcd = el(
    "div",
    { class: "lcd" },
    el("div", { class: "lcd-top" }, el("span", { class: "bars", attrs: { "aria-hidden": "true" } }), el("span", { text: "DemoPay" })),
    text,
    el("div", { class: "lcd-soft" }, left, right),
  );
  const keys = KEYS.map((k) => el("span", { class: "key", text: k }));
  const pad = el("div", { class: "pad", attrs: { "aria-hidden": "true" } }, el("span", { class: "call" }), el("span", { class: "nav-key" }), el("span", { class: "hang" }), ...keys);
  const root = el("div", { class: "phone" }, el("div", { class: "handset" }, el("div", { class: "speaker" }), el("div", { class: "glass" }, lcd), pad));
  let drawn = "";
  const draw = (key: string, state: string, nodes: (Node | string)[], soft: [string, string]) => {
    if (key === drawn) return;
    drawn = key;
    lcd.dataset.state = state;
    text.replaceChildren(...nodes);
    [left.textContent, right.textContent] = soft;
  };
  return {
    root,
    typed(words, last) {
      keys[0].classList.remove("down");
      draw(`typed ${last} ${words}`, "typed", [...(last ? [el("span", { class: "last", text: last })] : []), el("span", { class: "typing", text: words })], ["Send", "Clear"]);
    },
    show(view, pressing) {
      keys[0].classList.toggle("down", pressing);
      if (view.kind === "waiting") draw("waiting", "waiting", [el("span", { class: "wait", text: "Waiting" })], ["", "Cancel"]);
      else draw(view.text, view.hold ? "hold" : "answer", [view.text], view.ends ? ["OK", ""] : ["Answer", "Cancel"]);
    },
  };
}
