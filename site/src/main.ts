import "@fontsource-variable/gabarito/wght.css";
import "@fontsource/jersey-10/latin-400.css";
import "./style.css";
import type { Recordings } from "../../src/report/recorded";
import { makeChart } from "./dots";
import { makeChecker } from "./checker";
import { byId } from "./dom";
import type { Pick } from "./names";
import { makeRace } from "./race";

async function main() {
  makeChecker();
  const res = await fetch("./calls.json");
  if (!res.ok) throw new Error(`calls.json: ${res.status}`);
  const data = (await res.json()) as Recordings;
  const race = makeRace(data);
  const replay = (pick: Partial<Pick>) => {
    race.choose(pick);
    byId("stage").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    race.start();
  };
  makeChart(data, replay);
  byId("fault-play").addEventListener("click", () => replay({ question: "NG05", part: 0, round: 29 }));
}

main().catch((err: unknown) => {
  console.error(err);
  byId("note").textContent = "The recorded calls did not load. Reload the page to try again.";
});
