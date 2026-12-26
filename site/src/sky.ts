// Time as daylight. The sun goes down while the caller waits, and it is gone at
// ten seconds, the limit the phone network sets. The stage and the chart both use this.

import { HOLD_S, LIMIT_S } from "./play";

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** The sky after so many seconds. The last colour is the colour of the ground. */
const SKY = ([[0, "#a5dcf7"], [3, "#c4e7f0"], [4.6, "#fde7bd"], [6, "#ffcb8a"], [7.5, "#ff9a68"], [8.6, "#e4607c"], [9.4, "#8a4299"], [10, "#33307a"], [11, "#1a2150"], [12.5, "#101738"]] as [number, string][]).map(([t, c]) => ({ t, c: rgb(c) }));
const SUN = ([[0, "#ffd84a"], [5, "#ffd03e"], [7.5, "#ffb032"], [8.6, "#ff8246"], [10, "#ff5a3c"]] as [number, string][]).map(([t, c]) => ({ t, c: rgb(c) }));

function colourAt(stops: { t: number; c: Rgb }[], t: number): string {
  const next = stops.findIndex((s) => s.t > t);
  if (next === 0) return css(stops[0].c);
  if (next < 0) return css(stops.at(-1)!.c);
  const [a, b] = [stops[next - 1], stops[next]];
  const p = (t - a.t) / (b.t - a.t);
  return css(a.c.map((v, i) => Math.round(v + (b.c[i] - v) * p)) as Rgb);
}
const css = (c: Rgb) => `rgb(${c.join(" ")})`;
const share = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));

export type Sky = {
  sky: string;
  sun: string;
  /** 0: high. 1: just below the horizon. */
  sink: number;
  /** 0: daylight. 1: dark. */
  night: number;
};

export function skyAt(t: number): Sky {
  return { sky: colourAt(SKY, t), sun: colourAt(SUN, t), sink: share(t, 0, LIMIT_S), night: share(t, HOLD_S, LIMIT_S + 0.5) };
}
