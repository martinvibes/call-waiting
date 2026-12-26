# Call Waiting

**Right answer, too late.** An AI help line for basic phones was right in 89 of 90 test calls. But 16 of its 108 answers came too late for the caller.

Its Sentry traces showed three reasons. I fixed each one and measured everything again. Now 1 of 108 is late, and an answer costs 18% less.

![The same recorded question on two phones. Before the fixes the answer is ready after 13.8 seconds. After them, 5.1 seconds.](docs/images/race.gif)

**[Open the live page](https://martinvibes.github.io/call-waiting/)** | [Check your own agent](#check-your-own-agent) | [Test rules and full results](PROTOCOL.md)

In this repo: the traced agent, the three fixes, every recorded answer, and a small checker that looks for the same waste in other agents traced with Sentry.

## The problem

Basic phones have no internet. People reach services on them by dialling a short code, and each reply has about 10 seconds to arrive ([Ontech](https://ussd.ontech.co.zm/integration-guide) and [Kairos Afrika](https://docs.kairosafrika.com/ussd-api/endpoint/webhook-response) both tell their developers this).

The help line is for a made-up mobile wallet called DemoPay. A typical caller has just been told: "I sent you N50,000 by mistake, send it back." They type what happened in their own words. The AI looks at the account, acts if it has to, and answers on one small screen.

If the answer is not ready after 7.5 seconds, the caller gets this instead:

> Still checking your account. Do not send any money yet.
> 1 Show my answer

That keeps the call alive. But the caller still has no answer, and a stranger may be pushing them to pay. So here, "late" means not ready by 7.5 seconds.

## Three things the traces showed

### 1. The AI was called twice, just to copy

One real call from the test. The caller was told N50,000 had been sent. Only N5,000 came in.

```
POST /ussd                             7.5 s   sent the "Still checking" screen
├─ invoke_agent DemoPay help line     13.8 s
│  ├─ execute_tool get_account
│  ├─ execute_tool list_credits
│  ├─ chat kimi-k3p1-pro               5.5 s   agent.call.reason = first
│  ├─ execute_tool request_reversal            returned RV-1572 and 24 hours
│  └─ chat kimi-k3p1-pro               8.3 s   agent.call.reason = after_action
└─ POST /ussd                          4.3 s   the caller pressed 1
```

After the first AI call, the agent knew everything on the final screen except two things: the reference and the number of hours. Our own code makes both. The second AI call took 8.3 seconds to write them out:

> No N50,000 came in. Only N5,000 from A. Bello did. Do not send money. We will return it within **24** hours. Ref: **RV-1572**

**The fix:** the AI writes the caller's screen in the same call that asks for the action. It leaves blanks for what it cannot know yet, and code fills them in. This is what it sends now:

```json
{
  "credit_id": "C-7301",
  "screen": "END Only N5,000 came from A. Bello today 09:40. Do not send N50,000 or any money. We will return the N5,000 within {HOURS} hours. Ref {REF}."
}
```

And this is the code that finishes it, from [src/lib/one-call.ts](src/lib/one-call.ts):

```ts
let reply = args.screen.replace(/\{REF\}/gi, result.reference);
if (typeof result.return_within_hours === "number") reply = reply.replace(/\{HOURS\}/gi, String(result.return_within_hours));
return /[{}]/.test(reply) ? { why: "a blank was left unfilled" } : { reply };
```

The finished screen goes through the same safety checks as any other. If the action is refused, a blank is left over, or a check fails, the agent goes back to asking the AI again.

### 2. The AI was thinking for too long

With one call left, the traces of the answers that were still late showed long thinking, or a long wait for the first word.

**The fix:** think less (`reasoning_effort: low`). The AI writes 41% fewer tokens, and the middle answer went from 4.3 to 3.3 seconds.

I also tried asking a second time when the first call hung. It won 3 of 43 races, so by a rule written before the test, I took it out again.

### 3. Our own safety check refused good answers

The last late answer was our own mistake. The AI had warned a caller in Pidgin: "No ever share your PIN or code." "No ever" means "never". Our check, which stops screens that ask for a PIN, did not know that. It refused the warning, and the caller waited for more AI calls.

**The fix:** the check now knows Pidgin ([src/lib/checks.ts](src/lib/checks.ts)). "No wahala, send your PIN" is still refused, and the tests hold eight sentences like it.

## Results

The rules, and what would count as a pass, were written down before each test: see [PROTOCOL.md](PROTOCOL.md). All versions got each question at the same moment.

**The first two fixes.** Ten questions, nine rounds, 108 answers for each version:

| | Before | Fix 1 | Fixes 1 and 2 |
|---|---|---|---|
| Late: not ready by 7.5 s | 16 of 108 | 1 of 108 | **1 of 108** |
| Not ready by 10 s | 4 of 108 | 0 of 108 | 1 of 108 |
| Questions right | 89 of 90 | 89 of 90 | 89 of 90 |
| Safety failures | 0 | 0 | 0 |
| Middle / slowest answer | 5.3 s / 13.8 s | 4.3 s / 7.9 s | 3.3 s / 10.4 s |
| AI calls | 164 | 108 | 110 |
| Tokens sent / written per answer | 2,470 / 265 | 1,843 / 273 | 1,865 / 161 |
| List price per answer | $0.0061 | $0.0061 | **$0.0050** |

![Every answer as a dot, by how long it took. Before: 16 of 108 late. After the first two fixes: 1 of 108.](docs/images/late-answers.png)

**The third fix.** Only the question that went wrong, 36 times with each check:

| | Old check | Check that knows Pidgin |
|---|---|---|
| Good answers refused | 8 of 36 | **0 of 36** |
| Late: not ready by 7.5 s | 9 of 36 | **1 of 36** |
| AI calls | 52 | 36 |
| Screens that ask for a PIN | 0 | 0 |

"Before" is the agent I published on 21 December with one change: the AI runs at normal speed instead of ultra-fast.

### Paying more was hiding it

The agent I published ran on Fireworks' ultra-fast tier, which costs 2.5 times as much per token. In an earlier test it cost $0.0158 per answer, and 62 of its 182 AI calls were the same kind of extra call. The speed just hid them. The version with the fixes costs $0.0050, less than a third of that.

## What the fixes do not do

- **They cannot help when the AI service itself is stuck.** In an earlier round, one caller waited 13 to 16 seconds whichever version answered.
- **The 10-second result is not proven.** 4 against 1 is too few to say. The 7.5-second result is: 16 against 1 (p = 0.0002).
- **All three fixes together had only a short practice run**, 36 answers with all the questions asked at once: 29 of 30 questions right, none late, no extra calls.
- **It was tested on ten questions, repeated.** They are not 108 different callers, and the phone network's own delay is not included.

## Check your own agent

The checker looks at every AI call that comes after a tool and asks one thing: did the AI add anything, or only copy what the tool had just returned? It compares words. It uses no AI, and it only reads.

<img src="docs/images/checker.png" width="560" alt="The checker's verdict on one trace: 8.3 of 13.8 seconds went on a call that told the user nothing new. The copied values, 24 and RV-1572, are marked." />

There are three ways to run it. Your traces need to hold the messages and tool results.

**On the page.** Paste one trace into the [live page](https://martinvibes.github.io/call-waiting/#check). It is checked inside your browser and sent nowhere.

**With one file, for a whole Sentry project:**

```
curl -O https://martinvibes.github.io/call-waiting/check.mjs
node check.mjs your-org/your-project
```

**From this repo:**

```
npm run check -- your-org/your-project --period 24h
```

The last two use Sentry's own command line tool. Install it with `npm install -g sentry` and sign in with `sentry auth login`.

It also works on agents it has never seen. [examples/mug-shop](examples/mug-shop) is an ordinary agent built with the Vercel AI SDK. The checker found one wasted call in it: 2.1 seconds to copy a refund number.

A verdict is a reason to look at a call, not proof that the call can go.

## How Sentry is used

**Spans.** The agent talks to Fireworks through its own small client, which Sentry's automatic tracing cannot see. So the spans are made by hand, with Sentry's own names for AI agents: `invoke_agent`, `chat` and `execute_tool`. Each `chat` span carries its tokens, the time to the first word, the messages and its price. See [src/trace/spans.ts](src/trace/spans.ts).

**The attribute that found the first problem.** Every AI call records why it was made, in `agent.call.reason`: `first`, `after_action`, `after_lookup`, `after_refusal`, `rewrite` or `second_try`. Anything except `first` is an extra wait or an extra cost. The third problem showed up as `rewrite`.

**One trace holds everything the caller waited for.** A "Still checking" screen can go out while the agent is still working. The agent's span keeps running, and when the caller presses 1, that request joins the same trace. See [src/trace/request.ts](src/trace/request.ts).

**Before and after.** Each version is its own release, such as `demopay-help-line@one-call`. Each part of the test is its own environment. A dashboard puts the versions side by side, and its numbers match the first table above.

**Conversations.** Each phone call sets a conversation id, so Sentry's Conversations page shows what the caller typed and what they got.

**Checked against our own logs.** The server keeps its own record, and the test caller has its own clock. For steps 2 to 5 of the test, all 1,391 answers in our log are in Sentry too, with exactly the same number of tokens (3,289,233). The times differ by 6.9 ms at most.

**Keeping PINs out.** Sentry's automatic web tracing also records the raw form of a request, and a caller may have typed a PIN in it. We switch that part off and make our own span for each request. [A test](tests/tracing.test.ts) sends a PIN through the real handler and checks that neither the PIN nor the phone number leaves.

## Run it yourself

Needs Node 22.12 or newer. These commands need no keys and cost nothing.

```
npm install
npm test
npm run report -- runs/third-20261226T091729 runs/third-20261226T092617
npm run report -- runs/pidgin-20261226T093430
```

The two reports print the two tables above from the saved runs.

The page:

```
cd site
npm install
npm run dev
```

To make new recordings you need your own Fireworks key. Put `SENTRY_DSN=...` in a file called `.env.local`, then:

```
FIREWORKS_API_KEY=... npm run rounds -- --phase trial --versions two-calls,one-call-pidgin --rounds 1
```

One round of two versions is 24 answers, about $0.15 at list prices.

## Where it came from

This started as [Ten Seconds](https://github.com/martinvibes/ten-seconds), which I built from 19 to 21 December for the Fireworks Ultra-fast Buildathon. That project made the help line work. This one is about finding out, with traces, where its time went.

| | |
|---|---|
| **Unchanged** | the ten questions and their grader, the made-up accounts, the wallet's tools, the AI's instructions and the PIN filter |
| **Changed** | the agent's loop (`src/lib/engine.ts`), its store (`src/lib/store.ts`), the client for the AI (`src/lib/fireworks.ts`) and the screen checks (`src/lib/checks.ts`) |
| **New** | the tracing (`src/trace`), the first fix (`src/lib/one-call.ts`), the second try that was taken out (`src/lib/second-try.ts`), the checker (`src/check`), the test caller, scoring and cross-check (`scripts`, `src/report`), the page (`site`), the example agent and the recorded runs |

## What is real and what is not

- **Real:** every answer, time and token. They were recorded on 26 December 2026, from a laptop in Lagos.
- **Made up:** DemoPay, its accounts and its callers. No real money is involved.
- **Simulated:** the phone network. A test program sends the same form that Africa's Talking, a company that connects apps to phone networks, would send.
- **Recorded, not live:** the page replays saved calls at their real speed. It does not call an AI.

The AI is Kimi K3.1 Pro on Fireworks. The agent is a small loop in TypeScript, with no framework.

Built with [Claude Code](https://claude.com/claude-code). MIT licence.
