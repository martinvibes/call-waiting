import "@fontsource-variable/danfo/elsh.css";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/jersey-10/latin-400.css";
import "./style.css";
import type { Recordings } from "../../src/report/recorded";
import { makeChart } from "./dots";
import { makeChecker } from "./checker";
import { byId } from "./dom";
import { makeRace } from "./race";

async function main() {
  makeChecker();
  const res = await fetch("./calls.json");
  if (!res.ok) throw new Error(`calls.json: ${res.status}`);
  const data = (await res.json()) as Recordings;
  const race = makeRace(data);
  makeChart(data, (pick) => {
    race.choose(pick);
    byId("race").scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    race.start();
  });
}

main().catch((err: unknown) => {
  console.error(err);
  byId("result").textContent = "The recorded calls did not load. Reload the page to try again.";
});
