import "@fontsource-variable/gabarito/wght.css";
import "@fontsource/jersey-10/latin-400.css";
import "./style.css";
import type { Recordings } from "../../src/report/recorded";
import { makeChart } from "./dots";
import { makeChecker } from "./checker";
import { byId } from "./dom";
import type { Pick } from "./names";
import { makePhone } from "./phone";
import { phoneAt } from "./play";
import { makeRace } from "./race";

async function main() {
  makeChecker();
  const phone = makePhone();
  phone.show({ kind: "waiting" }, false);
  byId("hero-phone").append(phone.root);

  const res = await fetch("./calls.json");
  if (!res.ok) throw new Error(`calls.json: ${res.status}`);
  const data = (await res.json()) as Recordings;
  // The phone at the top shows the answer of the call that the page opens with.
  const opening = data.calls.find((c) => c.version === "one-call-low" && c.question === "NG03" && c.round === 28);
  if (opening) phone.show(phoneAt(opening.answers[0], Infinity), false);

  const race = makeRace(data);
  const watch = () => {
    byId("stage").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    race.start();
  };
  const replay = (pick: Partial<Pick>) => {
    race.choose(pick);
    watch();
  };
  makeChart(data, replay);
  byId("fault-play").addEventListener("click", () => replay({ question: "NG05", part: 0, round: 29 }));
  byId("watch").addEventListener("click", (e) => {
    e.preventDefault();
    watch();
  });
  // The chart and the call have just taken their place, so a link to a part below them is off.
  if (/^#[a-z]+$/.test(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

main().catch((err: unknown) => {
  console.error(err);
  byId("note").textContent = "The recorded calls did not load. Reload the page to try again.";
});
