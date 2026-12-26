// The second fix. Most answers come in time with one model call. The traces of the
// ones that still came too late show a call that got stuck, in one of two ways:
// the first word never came, or the model kept thinking. So the call is watched.
// If it is stuck, the same question is asked once more, and the first complete
// answer is used. The other call is stopped.

import type { ChatRequest, ModelCall } from "./fireworks";

/** No word at all by now: the request is stuck in a queue somewhere. */
export const SLOW_START_MS = 3_000;
/** Still thinking by now: at normal speed the answer would come too late. */
export const LONG_THINKING_MS = 4_500;

export type Stuck = "slow_start" | "long_thinking";
export type Wait = { slowStart: number; longThinking: number };
export const WATCH: Wait = { slowStart: SLOW_START_MS, longThinking: LONG_THINKING_MS };

/** Makes one model call. It must pass on `onToken` and stop when `signal` does. */
export type Ask = (req: ChatRequest, stuck: Stuck | null) => Promise<ModelCall>;

/** Why a call was stopped, so its span can say so. */
export class Outrun extends Error {
  constructor() {
    super("the other try answered first");
    this.name = "Outrun";
  }
}

/** Only the answer that is returned here is acted on, so nothing the agent does can happen twice. */
export async function askWatched(req: ChatRequest, ask: Ask, wait: Wait = WATCH): Promise<ModelCall> {
  const stops = [new AbortController(), new AbortController()];
  let heard = false;
  let answering = false;
  let stuck!: (why: Stuck | null) => void;
  const verdict = new Promise<Stuck | null>((resolve) => (stuck = resolve));
  const timers = [
    setTimeout(() => !heard && stuck("slow_start"), wait.slowStart),
    setTimeout(() => !answering && stuck("long_thinking"), wait.longThinking),
  ];
  const signalFor = (i: number) => (req.signal ? AbortSignal.any([req.signal, stops[i].signal]) : stops[i].signal);

  const first = ask(
    {
      ...req,
      signal: signalFor(0),
      onToken: (kind) => {
        heard = true;
        if (kind === "answer") answering = true;
      },
    },
    null,
  );
  try {
    // Either the first call ends by itself, well or badly, or it is found to be stuck.
    const why = await Promise.race([first.then(() => null), verdict]);
    if (!why) return await first;
    const second = ask({ ...req, signal: signalFor(1) }, why);
    const tries = [first, second];
    // The first complete answer wins. If one try breaks, the other can still answer.
    const winner = await Promise.any(tries.map((t, i) => t.then(() => i))).catch(() => 0);
    stops[1 - winner].abort(new Outrun());
    // Let the stopped call finish its own record before the agent goes on.
    await tries[1 - winner].catch(() => undefined);
    return await tries[winner];
  } finally {
    timers.forEach(clearTimeout);
  }
}
