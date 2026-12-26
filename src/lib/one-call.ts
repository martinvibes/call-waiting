// The fix. The traces showed the model being called a second time mostly to copy
// a reference code that our own tool had just made. So the model now writes the
// caller's screen in the same call that asks for the action, and leaves blanks
// for what it cannot know yet. Code fills the blanks in.

import { ACTION_TOOLS, DEMOPAY_TOOLS, type ToolResult } from "./demopay";
import { SYSTEM_PROMPT } from "./handbook";

const SCREEN_FIELD = {
  type: "string",
  description:
    "The full reply the caller will see if this works, written now and following every reply rule. " +
    "Write {REF} where the reference code goes and {HOURS} where the number of hours goes.",
};

type Tool = {
  type: "function";
  function: { name: string; description: string; parameters: { type: "object"; properties: Record<string, unknown>; required?: readonly string[] } };
};

/** The same tools, except that every action also needs the caller's screen. */
export const ONE_CALL_TOOLS: Tool[] = (DEMOPAY_TOOLS as readonly Tool[]).map((tool) => {
  if (!ACTION_TOOLS.includes(tool.function.name)) return tool;
  const { properties, required = [] } = tool.function.parameters;
  return {
    ...tool,
    function: {
      ...tool.function,
      parameters: { type: "object", properties: { ...properties, screen: SCREEN_FIELD }, required: [...required, "screen"] },
    },
  };
});

export const ONE_CALL_PROMPT = `${SYSTEM_PROMPT}

SCREENS FOR ACTIONS
- request_reversal, freeze_account and record_scam_report each need a screen: the full reply the caller will see if the action works. Write it when you call the tool.
- Every rule above applies to that screen too: plain English, and short enough for one screen. Do not use the word refund on it.
- You do not have the reference or the hours yet, so write {REF} and {HOURS} in their place. DemoPay fills them in and shows the screen at once. You are not asked again.
- Call only one of these tools at a time.`;

export type Prepared = { reply: string } | { why: string };

/** Fill in the model's prepared screen, or say why it cannot be used. */
export function fillScreen(ran: { name: string; args: Record<string, unknown>; result: ToolResult }[]): Prepared {
  if (ran.length !== 1) return { why: "more than one tool ran" };
  const [{ args, result }] = ran;
  if (result.error) return { why: "the action was refused" };
  if (typeof result.reference !== "string") return { why: "no reference came back" };
  if (typeof args.screen !== "string" || !/\{REF\}/i.test(args.screen)) return { why: "no {REF} in the screen" };

  let reply = args.screen.replace(/\{REF\}/gi, result.reference);
  if (typeof result.return_within_hours === "number") reply = reply.replace(/\{HOURS\}/gi, String(result.return_within_hours));
  return /[{}]/.test(reply) ? { why: "a blank was left unfilled" } : { reply };
}
