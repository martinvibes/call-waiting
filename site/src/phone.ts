// One basic phone: a small green screen and a keypad.

import { el } from "./dom";
import type { PhoneView } from "./play";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

export type Phone = {
  root: HTMLElement;
  title(name: string, note: string): void;
  /** Before the call: what the phone showed last, and the words the caller has typed. */
  typed(words: string, last?: string): void;
  show(view: PhoneView, pressing: boolean): void;
};

export function makePhone(side: "before" | "after"): Phone {
  const name = el("strong");
  const note = el("span");
  const text = el("p", { class: "lcd-text" });
  const left = el("span");
  const right = el("span");
  const lcd = el("div", { class: "lcd" }, el("div", { class: "lcd-top" }, el("span", { class: "bars", attrs: { "aria-hidden": "true" } }), el("span", { text: "DemoPay" })), text, el("div", { class: "lcd-soft" }, left, right));
  const keys = KEYS.map((k) => el("span", { class: "key", text: k }));
  const root = el(
    "figure",
    { class: "phone", attrs: { "data-side": side } },
    el("figcaption", {}, name, note),
    el("div", { class: "handset" }, el("div", { class: "speaker" }), lcd, el("div", { class: "nav-key", attrs: { "aria-hidden": "true" } }), el("div", { class: "keys", attrs: { "aria-hidden": "true" } }, ...keys)),
  );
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
    title(n, what) {
      name.textContent = n;
      note.textContent = what;
    },
    typed(words, last) {
      draw(`typed ${last} ${words}`, "typed", [...(last ? [el("span", { class: "last", text: last })] : []), el("span", { class: "typing", text: words })], ["Send", "Clear"]);
    },
    show(view, pressing) {
      keys[0].classList.toggle("down", pressing);
      if (view.kind === "waiting") draw("waiting", "waiting", [el("span", { class: "wait", text: "Waiting" })], ["", "Cancel"]);
      else draw(view.text, view.hold ? "hold" : "answer", [view.text], view.ends ? ["OK", ""] : ["Answer", "Cancel"]);
    },
  };
}
