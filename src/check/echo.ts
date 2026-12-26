// The echo checker. It reads the spans of one Sentry trace and, for every model
// call that follows a tool, asks: did the model learn anything here, or did it
// only repeat what the agent's own code had just handed it?
//
// No AI and no network: it compares words. So it also runs in a browser page,
// and the same trace always gets the same verdict. A verdict is a reason to
// look at a call, not proof that the call can go.

export type Span = {
  id: string;
  parentId: string | null;
  op: string;
  name: string;
  /** Seconds. */
  start: number;
  end: number;
  failed: boolean;
  data: Record<string, unknown>;
};

export type Verdict =
  /** The first call of a run. */
  | "first"
  /** Called again with no tool in between, for example to rewrite a bad answer. */
  | "again"
  /** Everything new in the reply was copied, whole, out of the tool's result. */
  | "echo"
  /** The tool said nothing the model did not already have. */
  | "repeat"
  /** It copied, or quoted nothing, but the wording may depend on what the tool said. */
  | "maybe"
  | "needed"
  /** One of two tries of the same call. The other one answered first. */
  | "stopped"
  /** It broke off before it said anything. */
  | "failed"
  /** The trace does not hold the messages, so there is nothing to compare. */
  | "no text";

export type Copied = { value: string; tool: string; field: string };

export type CheckedCall = {
  id: string;
  agent: string;
  model: string;
  start: number;
  seconds: number;
  verdict: Verdict;
  why: string;
  /** The tools that ran just before this call. */
  tools: string[];
  copied: Copied[];
  reply: string;
  inputTokens: number | null;
  outputTokens: number | null;
  cost: number | null;
};

export type Report = { calls: CheckedCall[]; runSeconds: number; echoSeconds: number };

/** More copied values than this, and the reply is a list or a table, not a sentence with blanks. */
const MAX_BLANKS = 5;
/** Words picked out of longer text. A couple can be chance; more means the model was reading. */
const MAX_READ_WORDS = 2;
const LOOKUP = /^(get|list|search|find|fetch|read|look_?up|query|check|view|show|retrieve|describe|count)(?=[A-Z_.-]|$)/;
const NOT_MODEL_CALLS = /^gen_ai\.(invoke_agent|create_agent|execute_tool|handoff|embeddings|rerank|invoke_workflow)$/;
const COMMON = new Set(
  "a an and are as at be been but by can did do does for from had has have he her his i if in into is it its me my no not of on or our she so that the their them then there they this to up us was we were will with you your".split(" "),
);

// ---------- words ----------

/** The words, numbers, times and codes in a text: "Ref: RV-6295." gives "ref" and "rv-6295". */
function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+(?:[-.,:/@_'’+][\p{L}\p{N}]+)*/gu) ?? [];
}
export function facts(text: string): Set<string> {
  return new Set(words(text));
}
/** "n45,000", "$45,000" and "45000" are the same amount. */
const same = (word: string) => (/^[a-z]{0,3}\d[\d,.]*$/.test(word) ? word.replace(/^[a-z]+/, "").replace(/,/g, "") : word);
const canon = (text: string) => words(text).map(same);

function parse(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

type Leaf = { field: string; value: string | number | boolean };
/** Every value inside a JSON result, with the name of the field it sits in. */
function leaves(value: unknown, field = ""): Leaf[] {
  if (Array.isArray(value)) return value.flatMap((v) => leaves(v, field));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => leaves(v, k));
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? [{ field, value }] : [];
}

/** True when `part` appears in `whole` as a run of neighbouring words. */
function hasRun(whole: string[], part: string[]): boolean {
  return part.length > 0 && whole.some((_, i) => part.every((w, j) => whole[i + j] === w));
}

// ---------- spans ----------

const pick = (s: Span, ...keys: string[]) => keys.map((k) => s.data[k]).find((v) => v !== undefined && v !== null && v !== "");
const number = (v: unknown) => (v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
const isTool = (s: Span) => s.op === "gen_ai.execute_tool";
const isAgent = (s: Span) => s.op === "gen_ai.invoke_agent";
const isModelCall = (s: Span) => s.op.startsWith("gen_ai.") && !NOT_MODEL_CALLS.test(s.op);

const inputOf = (s: Span) => pick(s, "gen_ai.input.messages", "gen_ai.request.messages");
const outputOf = (s: Span) => pick(s, "gen_ai.output.messages", "gen_ai.response.text");
const resultOf = (s: Span) => pick(s, "gen_ai.tool.call.result", "gen_ai.tool.output");
const toolName = (s: Span) => String(pick(s, "gen_ai.tool.name") ?? s.name.replace(/^execute_tool /, ""));

/** What the model said, and whether it asked for another tool. Its private thinking is left out. */
function readOutput(s: Span): { said: string; calledTool: boolean } {
  const said: string[] = [];
  let calledTool = Boolean((parse(pick(s, "gen_ai.response.tool_calls")) as unknown[] | undefined)?.length);
  const walk = (v: unknown) => {
    if (typeof v === "string") said.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const part = v as Record<string, unknown>;
      if (part.type === "reasoning" || part.type === "thinking") return;
      if (part.type === "tool_call" || part.type === "tool_use" || (part.tool_calls as unknown[] | undefined)?.length) calledTool = true;
      if (part.type === "tool_call" || part.type === "tool_use") return;
      walk(part.parts ?? part.content ?? part.text);
    }
  };
  walk(parse(outputOf(s)));
  return { said: said.join("\n"), calledTool };
}

/** An error the agent handed back as an ordinary result, without marking the span. */
function toolFailed(s: Span): boolean {
  if (s.failed) return true;
  const result = parse(resultOf(s));
  if (!result || typeof result !== "object" || Array.isArray(result)) return false;
  const r = result as Record<string, unknown>;
  return Boolean(r.error) || r.ok === false || r.success === false || /^(error|failed|failure)$/i.test(String(r.status ?? ""));
}

/** Two calls with the same words at the same time are two tries of one call. True for the one that was stopped. */
const wasOutrun = (s: Span, steps: Span[]) =>
  isModelCall(s) && s.failed && inputOf(s) !== undefined &&
  steps.some((o) => o !== s && isModelCall(o) && !o.failed && o.start < s.end && s.start < o.end && inputOf(o) === inputOf(s));

// ---------- the check ----------

function judge(call: Span, before: Span[]): Pick<CheckedCall, "verdict" | "why" | "tools" | "copied" | "reply"> {
  const { said: reply, calledTool } = readOutput(call);
  const previous = before.findLastIndex(isModelCall);
  const ran = before.slice(previous + 1).filter(isTool);
  const tools = ran.map(toolName);
  const verdict = (v: Verdict, why: string, copied: Copied[] = []) => ({ verdict: v, why, tools, copied, reply });

  if (previous < 0) return verdict("first", "The first call of the run.");
  if (call.failed && outputOf(call) === undefined) return verdict("failed", "This call broke off before it said anything.");
  if (!ran.length) return verdict("again", "The model was asked again with no tool in between.");
  if (ran.some(toolFailed)) return verdict("needed", `${tools.join(" and ")} failed, so the model had to react.`);
  if (calledTool) return verdict("needed", "The model went on to another tool.");
  if (outputOf(call) === undefined || ran.every((t) => resultOf(t) === undefined) || inputOf(before[previous]) === undefined) {
    return verdict("no text", "This trace does not hold the messages or the tool results, so there is nothing to compare.");
  }

  // Everything the model had seen or said before these tools ran.
  const known = new Set<string>();
  const learn = (v: unknown) => leaves(parse(v)).forEach((l) => canon(String(l.value)).forEach((w) => known.add(w)));
  for (const s of before.slice(0, previous + 1)) {
    if (isTool(s)) learn(resultOf(s));
    else [inputOf(s), outputOf(s), pick(s, "gen_ai.system_instructions"), pick(s, "gen_ai.tool.definitions", "gen_ai.request.available_tools")].forEach(learn);
  }
  for (const t of ran) learn(pick(t, "gen_ai.tool.call.arguments", "gen_ai.tool.input"));

  const said = canon(reply);
  const copied: Copied[] = [];
  const read = new Set<string>();
  let anythingNew = false;
  for (const t of ran) {
    for (const { field, value } of leaves(parse(resultOf(t)))) {
      if (typeof value === "boolean") {
        anythingNew ||= !before.slice(0, previous + 1).some((s) => isTool(s) && leaves(parse(resultOf(s))).some((l) => l.field === field && l.value === value));
        continue;
      }
      const raw = words(String(value));
      const fresh = raw.filter((w) => !known.has(same(w)) && !COMMON.has(w));
      if (!fresh.length) continue;
      anythingNew = true;
      const add = (v: string) => {
        if (!copied.some((c) => c.value === v)) copied.push({ value: v, tool: toolName(t), field });
      };
      if (hasRun(said, raw.map(same))) add(String(value));
      else {
        for (const w of fresh.filter((w) => said.includes(same(w)))) {
          if (/\d/.test(w)) add(w);
          else read.add(w);
        }
      }
    }
  }

  const list = copied.map((c) => c.value).join(", ");
  if (!anythingNew) return verdict("repeat", `${tools.join(" and ")} returned nothing the model did not already have.`);
  if (read.size > MAX_READ_WORDS) {
    return verdict("needed", `The model was reading. It used new facts from longer text: ${[...read].slice(0, 6).join(", ")}.`, copied);
  }
  if (!copied.length) return verdict("maybe", "The reply quotes nothing from the tool. If it only says \"done\", it could have been written earlier. If it depends on a yes or no, it could not.");
  if (copied.length > MAX_BLANKS) return verdict("maybe", `The reply copied ${copied.length} values. Code could fill them in, but this is more than a sentence with a blank.`, copied);
  if (tools.some((name) => LOOKUP.test(name))) return verdict("maybe", `The only new things in the reply were copied (${list}), but the tool looks like a lookup, so the wording may depend on them.`, copied);
  return verdict("echo", `The only new things in the reply were copied from the tool's result: ${list}. Code already had them.`, copied);
}

export function checkSpans(spans: Span[]): Report {
  const byId = new Map(spans.map((s) => [s.id, s]));
  const agentOf = (s: Span): Span | undefined => {
    let at = s.parentId ? byId.get(s.parentId) : undefined;
    while (at && !isAgent(at)) at = at.parentId ? byId.get(at.parentId) : undefined;
    return at;
  };
  const runs = new Map<string, Span[]>();
  for (const s of spans.filter((s) => isTool(s) || isModelCall(s))) {
    const key = agentOf(s)?.id ?? "";
    runs.set(key, [...(runs.get(key) ?? []), s]);
  }

  const calls: CheckedCall[] = [];
  let runSeconds = 0;
  for (const [agentId, steps] of runs) {
    steps.sort((a, b) => a.start - b.start);
    const agent = byId.get(agentId);
    runSeconds += agent ? agent.end - agent.start : Math.max(...steps.map((s) => s.end)) - steps[0].start;
    // A stopped try said nothing, so the rest of the run is judged as if it was never there.
    const live = steps.filter((s) => !wasOutrun(s, steps));
    const stopped = { verdict: "stopped" as const, why: "A second try of the same call answered first, so this one was stopped.", tools: [], copied: [], reply: "" };
    for (const s of steps.filter(isModelCall)) {
      calls.push({
        id: s.id,
        agent: String((agent && pick(agent, "gen_ai.agent.name")) ?? pick(s, "gen_ai.agent.name") ?? "agent"),
        model: String(pick(s, "gen_ai.response.model", "gen_ai.request.model") ?? "unknown model"),
        start: s.start,
        seconds: s.end - s.start,
        ...(live.includes(s) ? judge(s, live.slice(0, live.indexOf(s))) : stopped),
        inputTokens: number(pick(s, "gen_ai.usage.input_tokens")),
        outputTokens: number(pick(s, "gen_ai.usage.output_tokens")),
        cost: number(pick(s, "gen_ai.cost.total_tokens", "gen_ai.usage.total_cost")),
      });
    }
  }
  calls.sort((a, b) => a.start - b.start);
  const echoSeconds = calls.filter((c) => c.verdict === "echo" || c.verdict === "repeat").reduce((sum, c) => sum + c.seconds, 0);
  return { calls, runSeconds, echoSeconds };
}

/** Reads what `sentry trace view <trace> --json --spans all` prints. */
export function readTrace(json: unknown): Span[] {
  const roots = Array.isArray(json) ? json : (json as { spans?: unknown } | null)?.spans;
  if (!Array.isArray(roots) || !roots.length || !roots.every((s) => s && typeof s === "object" && "span_id" in s)) {
    throw new Error("This does not look like a Sentry trace. It should be the output of: sentry trace view <org>/<project>/<trace> --json --spans all");
  }
  const spans: Span[] = [];
  const walk = (raw: Record<string, unknown>) => {
    const data = (raw.data ?? {}) as Record<string, unknown>;
    const status = String(raw.status ?? data["span.status"] ?? "ok");
    spans.push({
      id: String(raw.span_id),
      parentId: raw.parent_span_id ? String(raw.parent_span_id) : null,
      op: String(raw.op ?? ""),
      name: String(raw.name ?? raw.description ?? ""),
      start: Number(raw.start_timestamp),
      end: Number(raw.end_timestamp ?? raw.timestamp),
      failed: !["ok", "unknown", "undefined", "null", ""].includes(status),
      data,
    });
    for (const child of (raw.children as Record<string, unknown>[] | undefined) ?? []) walk(child);
  };
  roots.forEach(walk);
  return spans;
}
