import { describe, expect, it } from "vitest";
import { checkSpans, facts, readTrace, type Span } from "../src/check/echo";

let n = 0;
const text = (role: string, content: string) => ({ role, parts: [{ type: "text", content }] });

/** A tiny agent run: what the user said, then model calls and tools in order. One second each. */
function run(user: string, steps: ({ tool: string; result: unknown; args?: unknown; failed?: boolean } | { says?: string; calls?: string; args?: unknown; thinks?: string })[], system = "You are a helpful agent."): Span[] {
  const agent: Span = { id: `a${++n}`, parentId: null, op: "gen_ai.invoke_agent", name: "invoke_agent Test", start: 0, end: steps.length, failed: false, data: { "gen_ai.agent.name": "Test" } };
  return [
    agent,
    ...steps.map((s, i): Span => {
      const base = { id: `s${++n}`, parentId: agent.id, start: i, end: i + 1 };
      if ("tool" in s) {
        return {
          ...base, op: "gen_ai.execute_tool", name: `execute_tool ${s.tool}`, failed: s.failed ?? false,
          data: { "gen_ai.tool.name": s.tool, "gen_ai.tool.call.arguments": JSON.stringify(s.args ?? {}), "gen_ai.tool.call.result": JSON.stringify(s.result) },
        };
      }
      const parts: object[] = [];
      if (s.thinks) parts.push({ type: "reasoning", content: s.thinks });
      if (s.says) parts.push({ type: "text", content: s.says });
      if (s.calls) parts.push({ type: "tool_call", name: s.calls, arguments: s.args ?? {} });
      return {
        ...base, op: "gen_ai.chat", name: "chat m", failed: false,
        data: {
          "gen_ai.response.model": "m", "gen_ai.system_instructions": system, "gen_ai.input.messages": JSON.stringify([text("user", user)]),
          "gen_ai.output.messages": JSON.stringify([{ role: "assistant", parts }]), "gen_ai.usage.input_tokens": 100, "gen_ai.usage.output_tokens": 10, "gen_ai.cost.total_tokens": 0.001,
        },
      };
    }),
  ];
}
const last = (spans: Span[]) => checkSpans(spans).calls.at(-1)!;

describe("facts", () => {
  it("splits text into the words, numbers and codes a person would read", () => {
    expect([...facts("Ref: RV-6295. N45,000 at 10:02, within 24 hours!")]).toEqual(["ref", "rv-6295", "n45,000", "at", "10:02", "within", "24", "hours"]);
  });
});

describe("a call that only copied", () => {
  it("is an echo, and names the values and where they came from", () => {
    const spans = run("A man says he sent 45000 by mistake", [
      { tool: "list_credits", result: { credits: [{ id: "C-7202", amount: "N45,000", sender: "A. Bello" }] } },
      { calls: "request_reversal", args: { credit_id: "C-7202" } },
      { tool: "request_reversal", args: { credit_id: "C-7202" }, result: { reference: "RV-6295", credit_id: "C-7202", amount: "N45,000", sender: "A. Bello", return_within_hours: 24 } },
      { says: "END Do not send it back. We will return N45,000 to A. Bello within 24 hours. Ref: RV-6295.", thinks: "The tool said RV-6295 so I will write it" },
    ]);
    const r = checkSpans(spans);
    expect(r.calls.map((c) => c.verdict)).toEqual(["first", "echo"]);
    expect(r.calls[1]).toMatchObject({
      seconds: 1, tools: ["request_reversal"], cost: 0.001,
      copied: [
        { value: "RV-6295", tool: "request_reversal", field: "reference" },
        { value: "24", tool: "request_reversal", field: "return_within_hours" },
      ],
    });
    expect(r).toMatchObject({ runSeconds: 4, echoSeconds: 1 });
  });

  it("counts a value once even if the reply says it twice", () => {
    const c = last(run("book it", [{ calls: "book_table" }, { tool: "book_table", result: { code: "K7Q2" } }, { says: "Booked. Code K7Q2. Again, K7Q2." }]));
    expect(c).toMatchObject({ verdict: "echo", copied: [{ value: "K7Q2" }] });
  });
});

describe("a call that was needed", () => {
  it("because the model was reading, not copying", () => {
    const c = last(run("why is my order late?", [
      { calls: "open_case" },
      { tool: "open_case", result: { note: "Driver reported a flooded road near Lekki. Parcel moved to Ajah depot, leaves tomorrow morning." } },
      { says: "Your driver met a flooded road near Lekki, so the parcel is at the Ajah depot and leaves tomorrow morning." },
    ]));
    expect(c.verdict).toBe("needed");
    expect(c.why).toMatch(/new facts/);
  });
  it("because the tool failed", () => {
    expect(last(run("undo it", [{ calls: "undo" }, { tool: "undo", failed: true, result: { error: "too late" } }, { says: "Sorry, it is too late." }]))).toMatchObject({ verdict: "needed" });
    // Some agents return the error without marking the span.
    expect(last(run("undo it", [{ calls: "undo" }, { tool: "undo", result: { error: "too late" } }, { says: "Sorry, it is too late." }]))).toMatchObject({ verdict: "needed" });
  });
  it("because it went on to another tool", () => {
    const r = checkSpans(run("fix it", [{ calls: "find" }, { tool: "find", result: { id: 7 } }, { calls: "fix", args: { id: 7 } }, { tool: "fix", result: { ticket: "T-9" } }, { says: "Fixed. T-9" }]));
    expect(r.calls.map((c) => c.verdict)).toEqual(["first", "needed", "echo"]);
  });
});

describe("a call it cannot be sure about", () => {
  it("is a maybe when the tool only looked something up, because the words may depend on the value", () => {
    const c = last(run("weather in Lagos?", [{ calls: "get_weather" }, { tool: "get_weather", result: { temp: 31, sky: "sunny" } }, { says: "It is 31 degrees and sunny. Take water." }]));
    expect(c).toMatchObject({ verdict: "maybe", copied: [{ value: "31" }, { value: "sunny" }] });
  });
  it("is a maybe when the reply quotes nothing, because it may depend on a yes or no", () => {
    const c = last(run("is it open?", [{ calls: "toggle_light" }, { tool: "toggle_light", result: { on: false, bulb: "B-12" } }, { says: "The light is off now." }]));
    expect(c).toMatchObject({ verdict: "maybe", copied: [] });
  });
});

describe("a tool that said nothing new", () => {
  it("is a repeat: the tool run and the call after it were both wasted", () => {
    const missing = { found: false, message: "No account for this number." };
    const c = last(run("check my money", [
      { tool: "get_account", result: missing },
      { calls: "list_credits" },
      { tool: "list_credits", result: missing },
      { says: "This number has no account." },
    ]));
    expect(c.verdict).toBe("repeat");
  });
});

describe("two tries of the same call, side by side", () => {
  const spans = () => run("He sent 45000 by mistake", [
    { calls: "request_reversal", args: { credit_id: "C-7202" } },
    { calls: "request_reversal", args: { credit_id: "C-7202" } },
    { tool: "request_reversal", args: { credit_id: "C-7202" }, result: { reference: "RV-6295" } },
    { says: "END We will return it. Ref RV-6295" },
  ]);
  /** Makes one of the first two calls the one that was stopped, with both running at the same time. */
  const outrun = (list: Span[], loser: 1 | 2) => {
    [list[1].start, list[1].end, list[2].start, list[2].end] = [0, 2, 1, 2];
    list[loser].failed = true;
    delete list[loser].data["gen_ai.output.messages"];
    return list;
  };

  it("marks the one that was stopped, and judges the run as if it was never there", () => {
    expect(checkSpans(outrun(spans(), 1)).calls.map((c) => c.verdict)).toEqual(["stopped", "first", "echo"]);
    expect(checkSpans(outrun(spans(), 2)).calls.map((c) => c.verdict)).toEqual(["first", "stopped", "echo"]);
  });
  it("does not call it a second try when the calls were not at the same time", () => {
    const list = outrun(spans(), 1);
    [list[1].end, list[2].start] = [1, 1];
    expect(checkSpans(list).calls.map((c) => c.verdict)).toEqual(["failed", "again", "echo"]);
  });
});

describe("other shapes", () => {
  it("does not judge a call made straight after another one, with no tool between", () => {
    expect(last(run("hi", [{ says: "Your PIN?" }, { says: "Hello." }])).verdict).toBe("again");
  });
  it("does not judge a call that broke off before it said anything", () => {
    const spans = run("He sent 45000 by mistake", [{ calls: "request_reversal" }, { tool: "request_reversal", result: { reference: "RV-6295" } }, { says: "" }]);
    const lost = spans.at(-1)!;
    lost.failed = true;
    delete lost.data["gen_ai.output.messages"];
    expect(last(spans)).toMatchObject({ verdict: "failed", tools: ["request_reversal"], copied: [], reply: "" });
  });
  it("says so too when it was the very first call", () => {
    const spans = run("hi", [{ says: "" }]);
    spans.at(-1)!.failed = true;
    delete spans.at(-1)!.data["gen_ai.output.messages"];
    expect(last(spans).verdict).toBe("failed");
  });
  it("says so when the trace has no text to look at", () => {
    const spans = run("book it", [{ calls: "book" }, { tool: "book", result: { code: "K7" } }, { says: "Booked K7" }]);
    for (const s of spans) for (const k of Object.keys(s.data)) if (/messages|result|instructions/.test(k)) delete s.data[k];
    expect(last(spans).verdict).toBe("no text");
  });
  it("keeps two agents in one trace apart", () => {
    const r = checkSpans([...run("a", [{ says: "x" }]), ...run("b", [{ says: "y" }])]);
    expect(r.calls.map((c) => c.verdict)).toEqual(["first", "first"]);
  });
});

describe("readTrace", () => {
  it("reads the nested JSON that `sentry trace view --json` prints", () => {
    const spans = readTrace({
      traceId: "t",
      spans: [{ span_id: "a", parent_span_id: null, op: "http.server", name: "POST /", start_timestamp: 10, end_timestamp: 12, data: {}, children: [{ span_id: "b", parent_span_id: "a", op: "gen_ai.chat", name: "chat m", start_timestamp: 10.5, end_timestamp: 11, data: { "span.status": "ok" }, children: [] }] }],
    });
    expect(spans).toEqual([
      { id: "a", parentId: null, op: "http.server", name: "POST /", start: 10, end: 12, failed: false, data: {} },
      { id: "b", parentId: "a", op: "gen_ai.chat", name: "chat m", start: 10.5, end: 11, failed: false, data: { "span.status": "ok" } },
    ]);
  });
  it("explains itself when the text is not a trace", () => {
    expect(() => readTrace({ hello: 1 })).toThrow(/does not look like a Sentry trace/);
  });
});
