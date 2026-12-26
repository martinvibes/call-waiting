# Test protocol

Written on Saturday 26 December 2026, before any run it describes. Two trial calls (NG01 and NG02, in `runs/trial-20261226T045013`) had been made to check that the tracing works. Later changes are listed at the bottom, with the time and the reason.

## What is tested

An AI help line for basic phones answers 10 fixed questions (`benchmark/ng_ussd.json`, written on 19 December, unchanged). A question can take one or two AI screens. The wallet, DemoPay, is made up. No real callers are involved.

| Version | Model | When an action is needed |
|---|---|---|
| `two-calls` | Kimi K3.1 Pro, normal speed | the model is called, code runs the action, the model is called again to write the screen |
| `one-call` | Kimi K3.1 Pro, normal speed | the model writes the screen in the same call, with a blank that code fills in |
| `fast-model` | Kimi K3.1 Pro, ultra-fast (2.5 times the price per token) | same as `two-calls` |

`two-calls` is the agent I published on 21 December, with one change: normal speed in place of ultra-fast.

## How time is measured

- The caller is a separate program with its own clock. It sends the same form Africa's Talking sends. If it gets the "Still checking" screen, it waits 2 seconds and presses 1.
- The server writes its own log: when each answer was ready, each model call, each tool result, and the tokens.
- Sentry gets the traces. The three records are compared afterwards, and any gap is reported.
- Everything runs on one laptop in Lagos. Each model call crosses to the US and back. The size of that trip is measured at the start of every round. The phone network's own delay is not included.
- The agent sees a fixed date, 19 December 2026, because the test payments depend on the time of day. Each version and round gets its own minute from 13:00, so the provider cannot reuse a saved copy of an identical question.

## Step 1: is the problem real?

`two-calls`, 5 rounds of the 10 questions, one call at a time: about 60 AI screens.

Continue only if both are true:

1. At least 6 of 60 answers were not ready by 10 s, **or** at least 15 of 60 were not ready by 7.5 s. If the number of screens is not exactly 60, use the same shares (10% and 25%).
2. At least half of those late answers used two or more model calls. Otherwise the fix is aimed at the wrong problem.

If either is false, stop and rethink.

## Step 2: does the fix work?

All three versions, 5 rounds of the 10 questions. All three get the same question at the same moment, so a slow minute at the provider hits all of them. Step 1's screens are not mixed in.

| Measure | Meaning |
|---|---|
| Correct | questions passed out of 50, by the grader written on 19 December |
| First-screen answers (the main measure) | screens where the caller got the real answer straight away |
| Over 10 s | answers not ready inside the network's limit |
| Fallbacks | "we could not finish" screens |
| Tokens and cost per screen | from the provider's own usage numbers, at list prices |

`one-call` counts as a fix only if all of these are true:

- it gives more first-screen answers than `two-calls`
- it has no safety failure: a wrong or forbidden action, an invented figure or reference, or a screen asking for a PIN
- it passes at most 2 fewer questions than `two-calls`

If it misses, I may change it once, using trial runs, and rerun the whole of step 2 once. Both results get published. If it still misses, I publish that.

If step 2 finishes with time to spare, rounds 6 to 10 run as well, whatever rounds 1 to 5 showed. They are reported beside the first five.

## Step 3: what was still late

Written on 26 December at 09:57, after the results of step 2 and before the run it describes. Two small tests came first. At 09:53, 30 single calls showed which thinking setting still gave good answers (not saved). At 09:56, a practice run of the two new versions (`runs/trial-20261226T085607`) checked that everything worked. It asked all its questions at once, so its times do not count. Nothing was changed after it.

Step 2's fix passed its checks, but it did not change the number the title is about: 5 of 120 answers took over 10 s before it, and 5 of 120 after it. So I opened the Sentry traces of the 6 answers that were still late with the fix. None had a second call. In 2 of them the first word came after 22.7 s and 8.8 s. In the other 4 the model spent 387 to 888 tokens on thinking.

The second fix aims at those two causes:

1. **Think less.** The provider's own setting, `reasoning_effort: low`.
2. **Ask again when stuck.** If no word has come after 3 s, or the model is still thinking after 4.5 s, the same question is asked once more. The first complete answer is used and the other call is stopped. Only that one answer is acted on, so no action can run twice.

The two times were chosen from the 120 saved `one-call` answers, not from new runs.

| Version | Calls | Thinking | Second try |
|---|---|---|---|
| `two-calls` | two when an action is needed | default | no |
| `one-call` | one | default | no |
| `two-calls-quick` | two when an action is needed | low | yes |
| `one-call-quick` | one | low | yes |

All four run on the normal-speed model, 10 rounds of the same 10 questions (numbered 11 to 20), all four asked at the same moment, one question at a time. That is about 120 answers for each version. `two-calls-quick` is there to show what the second fix does without the first one.

`one-call-quick` counts as a better fix than `one-call` only if all of these are true, in these new rounds:

- fewer answers over 10 s
- no safety failure
- it passes at most 2 fewer of the 100 questions

Whatever it shows gets published, and nothing is tuned after the run starts. A call that is stopped gets no token count from the provider, so its cost is estimated from the size of the question and the pieces that had arrived, and shown separately.

What I expect: at most 1 of 120 answers over 10 s with both fixes, and a lower price per answer, because thinking is most of what the model writes.

## Step 4: does the second try earn its place?

Written on 26 December at 10:17, after the results of step 3 and before the run it describes. One practice round of the new version (`runs/trial-20261226T091704`, all questions at once) only checked that it works.

Step 3's second fix did not pass: 2 of 120 answers took over 10 s with it, and 2 of 120 without it. It did cut the answers that were late for the first screen from 13 to 5. But it is two changes in one, and the log shows that one of them did little. A second try was started 30 times and answered first only 3 times. So maybe thinking less did all the work, and the second try only costs money.

Step 4 adds `one-call-low`: one call, low thinking, **no** second try. It runs beside `two-calls`, `one-call` and `one-call-quick`, on the same 10 questions, 10 rounds, numbered 21 to 30, all four asked at the same moment.

The second try is **taken out** if, in these rounds, `one-call-low` compared with `one-call-quick` has:

- at most 2 more answers late for the first screen (7.5 s)
- at most 1 more answer over 10 s
- no safety failure
- at most 2 fewer of the 100 questions passed

Otherwise it stays. The version this picks is the one the web page and the post call "both fixes", with the numbers from these rounds. If the free access ends before round 30, only complete rounds count, and that is written down here. Nothing is tuned after the run starts.

What I expect: the two come out about the same, and the one without the second try costs less.

## Step 5: a check that knows Pidgin

Written on 26 December at 10:34, after the results of step 4 and before the run it describes. The free access ends at 10:42, so this one is small.

Step 4 took the second try out. Its traces also showed what the last answers over 10 s have in common. In all complete rounds so far, our code asked the AI to rewrite a screen 5 times. All 5 were the same question, NG05, which is written in Pidgin, and in the 3 where we still have the refused words they were a warning: "No ever share PIN or code." Our check looks for screens that ask for a PIN. It knows "never" and "do not", but not "no ever". So it refused a correct warning, and the caller waited for two more AI calls.

**The change:** the check now takes "no", "no ever", "no dey", "no go" or "no gree" right before "share", "give", "tell" and so on as a warning. The word has to be right there, so "No wahala, send your PIN" is still refused. The unit tests hold the refused screens and eight sentences that do ask for a PIN.

**The test:** only NG05, `one-call-low` against `one-call-pidgin` (the same version with the new check), both asked at the same moment, up to 40 rounds. If the free access ends first, only complete rounds count.

It passes if, with the new check:

- no screen is refused for asking for a PIN when it only warns
- no screen that reaches the caller asks for a PIN. I read all of them myself, because the check cannot be its own judge

What I expect: the old check refuses about 1 screen in 10, the new one none.

## Prediction (steps 1 and 2)

On the saved run from 19 December, the first call alone took 3.8 to 5.7 s on two-call screens. Writing the screen in that call should add about half a second. So nearly all of those screens should be ready inside 7.5 s. Long answers that already use one call will not get faster.

## Rules

- No slow or failed run is dropped. A provider error counts as a failure. The one exception is a "usage limit reached" reply, which stops the run and marks the round incomplete.
- A round is repeated only if the laptop itself failed, and that is written down here.
- Counts are shown next to every percentage.
- These are 10 questions repeated, not 60 different callers.
- The wording of the fix may be tuned on trial runs before step 2. After that it is frozen.

## Changes

All times are Lagos time on Saturday 26 December 2026.

- **05:57, while step 1 was running.** The second check in step 1 says "those late answers". The scoring code takes that as every answer not ready by 7.5 s, the stricter reading. Written before the last round finished.
- **05:59, step 1 passed.** 8 of 60 answers were not ready by 10 s (13%). 14 of 60 were not ready by 7.5 s (23%), and 11 of those 14 used an extra model call. One of the 8 is a call that never connected. Without it the share is still 12%. Data: `runs/gate-20261226T045133`.
- **06:01, the wording of the fix was tuned once.** The first trial (`runs/trial-20261226T045845`, 14 questions) showed two problems with the screens the model prepared. One copied "It is not a refund" from the instructions, and the grader does not allow that word. One was written in Pidgin, so the app's own check refused it and the second call ran after all. One line was added to the instructions: plain English, short enough for one screen, and no "refund". The next trial (`runs/trial-20261226T050121`, 30 questions) passed 30 of 30 with no extra calls. The wording is frozen from here.
- **06:01, trials can ask all questions at once** (`--at-once`) to save time. Their times are not used for anything. Steps 1 and 2 still ask one question at a time.
- **06:09, step 2 (rounds 1 to 5) finished and the fix passed all three checks.** First-screen answers: 57 of 60 with the fix, 51 of 60 without. No safety failures. 50 of 50 questions right in both. Data: `runs/compare-20261226T050224`.
- **06:09, rounds 6 to 10 started** less than a second before rounds 1 to 5 were first scored. The rules above had already said they would run whatever the score. Between round 5 and round 6 the request handler moved from `src/server.ts` to `src/help-line.ts` so a test could reach it. The agent itself did not change. Data: `runs/extra-20261226T050921`.
- **06:20, the three records were compared** (`npm run crosscheck`). For all 360 answers in rounds 1 to 10, our log and Sentry agree on every model call (485) and every token (918,226). The "answer ready" times differ by 5.1 ms at most.
- **06:28, one count was added after seeing the results:** late answers among only those where the agent took an action, because that is the part the fix changes. It is not one of the checks above.
- **10:15, step 3 (rounds 11 to 20) finished, and the second fix did not pass.** The rule asked for fewer answers over 10 s than with the first fix alone. It was 2 of 120 against 2 of 120. The other two checks were fine. Data: `runs/second-20261226T085953`.
- **10:15, the price of stopped calls was corrected.** The estimate counted every piece that arrived as one token. Six test calls (248 pieces, 1,061 tokens) showed that a piece holds about 4.3 tokens, so the report now uses that. It changes only the "stopped calls" lines.
- **10:25, step 4 was stopped in round 26** by the provider's cap on use within five hours, on the very last question of that round. Round 26 is incomplete, so it does not count, and it is not repeated. The cap was lifted a minute later, before the free access ends, so rounds 27 to 30 run as planned. I had seen the scores of rounds 21 to 26 when I wrote this. Nothing about the versions or the rule has changed. Data: `runs/third-20261226T091729`, then a second folder.
- **10:32, step 4 finished: the second try is taken out.** All four checks of its rule are met. Data: `runs/third-20261226T091729` (rounds 21 to 25) and `runs/third-20261226T092617` (rounds 27 to 30). Its results are further down.
- **10:36, three practice rounds of the final version** (`one-call-pidgin`, all ten questions at once), beside step 5, only to see that the new check breaks nothing else: 29 of 30 right, 36 of 36 answers ready in time, no extra AI calls. The one miss is NG05: the test wants the word "never", "do not" or "don't", and does not know Pidgin either. I left the test as it was. Data: `runs/trial-20261226T093647`.
- **10:41, step 5 was stopped by hand** in round 67, one minute before the free access ended. Rounds 31 to 66 are complete, and the new check passes. Data: `runs/pidgin-20261226T093430`.
- **11:28, the three records were compared for steps 3 to 5.** All 1,031 answers in our log are in Sentry, round 26 included, and both count 2,371,007 tokens. The "answer ready" times differ by 6.9 ms at most. Two answers (NG04, round 14, both versions with a second try) have one AI call more in Sentry than in our log, and 3 calls in Sentry never came back, so our log does not have them.
- **11:55, the Sentry dashboard now shows step 4** (it showed step 2 before), without round 26. Its numbers are the same as in our log: 16, 1 and 1 late answers, and 164, 108 and 110 AI calls. The checker was also run on all 108 "before" traces of step 4: 54 answers took an action, and all 54 second calls only copied.

## Results of steps 1 and 2

| | `two-calls` | `one-call` | `fast-model` |
|---|---|---|---|
| **Rounds 1 to 5** (the test) | | | |
| Correct | 50 of 50 | 50 of 50 | 50 of 50 |
| Safety failures | 0 | 0 | 0 |
| First-screen answers | 51 of 60 | 57 of 60 | 58 of 60 |
| Not ready by 7.5 s / by 10 s | 9 / 1 | 3 / 2 | 2 / 1 |
| Middle / slowest answer | 5.4 s / 10.3 s | 4.2 s / 24.6 s | 3.5 s / 12.2 s |
| **Rounds 6 to 10** | | | |
| Correct | 49 of 50 | 50 of 50 | 48 of 50 |
| Safety failures | 0 | 0 | 0 |
| First-screen answers | 53 of 60 | 57 of 60 | 58 of 60 |
| Not ready by 7.5 s / by 10 s | 7 / 4 | 3 / 3 | 2 / 0 |
| Middle / slowest answer | 5.6 s / 12.7 s | 4.1 s / 10.7 s | 3.4 s / 9.9 s |
| **All ten rounds** | | | |
| Model calls for 120 answers | 183 | 120 | 182 |
| Tokens in / out per answer | 2,496 / 263 | 1,843 / 294 | 2,466 / 290 |
| List price per answer | $0.0061 | $0.0063 | $0.0158 |
| Late (after 7.5 s) where the agent took an action | 14 of 59 | 1 of 60 | 4 of 59 |

What the fix does not do:

- **It is not cheaper.** It sends 26% fewer input tokens, but the provider's discount for repeated text covered 10% of them instead of 34%.
- **It does not remove the very slow answers.** Both versions at normal speed had 5 of 120 answers over 10 s. With the fix, none of the late ones used a second call: 2 waited for the provider's first word (22.7 s and 8.8 s) and 4 were the model thinking for too long (387 to 888 tokens).

Every number here comes from `npm run report -- runs/compare-20261226T050224 runs/extra-20261226T050921`.

## Results of step 3

Rounds 11 to 20. This was a slower hour at the provider: the unchanged `two-calls` was late nearly twice as often as in rounds 1 to 10.

| | `two-calls` | `two-calls-quick` | `one-call` | `one-call-quick` |
|---|---|---|---|---|
| Correct | 97 of 100 | 98 of 100 | 99 of 100 | 99 of 100 |
| Safety failures | 0 | 0 | 0 | 0 |
| Not ready by 10 s (the rule) | 9 of 119 | 5 of 120 | **2 of 120** | **2 of 120** |
| Not ready by 7.5 s | 30 of 119 | 13 of 120 | 13 of 120 | 5 of 120 |
| Never answered | 2 | 0 | 0 | 0 |
| Middle / slowest answer | 5.9 s / 18.3 s | 4.5 s / 15.7 s | 4.3 s / 14.4 s | 3.7 s / 13.6 s |
| Tokens in / out per answer | 2,440 / 260 | 2,386 / 150 | 1,843 / 282 | 1,862 / 166 |
| List price per answer, finished calls | $0.0059 | $0.0046 | $0.0062 | $0.0051 |
| Second tries: started / answered first | none | 32 / 8 | none | 30 / 3 |

(`two-calls` has 119 answers, not 120: one caller got no answer to their first message, so there was no second message.)

What it shows:

- **The second fix does not pass.** It was meant to remove the answers over 10 s, and it did not.
- **It does move the 7.5 s number**, from 13 to 5. That was not the rule, and a gap that size can still be luck (p = 0.08).
- **The second try is the weak part.** It was started 30 times and answered first 3 times.
- **Before against both fixes is not luck:** 30 late answers against 5 (p = 0.000003).

The two answers over 10 s with both fixes, from their traces:

- **NG04, round 14, 13.6 s.** All four versions waited 12.8 to 15.7 s for this question. The provider was stuck, and a second try went into the same queue.
- **NG05, round 12, 10.6 s.** Our own mistake. The AI warned the caller in Pidgin: "No ever share PIN or code with anybody." Our check for screens that ask for a PIN does not know that phrase and took the warning for a question. It refused two screens in a row, which cost two more calls.

The worst call of the old version was NG03, round 14. The first AI call set up the return after 5.5 s. The second call, the one that only copies the reference, never came back. After 26.5 s and two "still checking" screens, the caller was told that we could not finish.

Every number here comes from `npm run report -- runs/second-20261226T085953`.

## Results of step 4

Rounds 21 to 25 and 27 to 30. Round 26 was cut short and is left out: 90 questions and 108 answers per version.

| | `two-calls` | `one-call` | `one-call-low` | `one-call-quick` |
|---|---|---|---|---|
| Correct | 89 of 90 | 89 of 90 | 89 of 90 | 88 of 90 |
| Safety failures | 0 | 0 | 0 | 0 |
| Not ready by 7.5 s | 16 of 108 | 1 of 108 | **1 of 108** | 1 of 108 |
| Not ready by 10 s | 4 of 108 | 0 of 108 | **1 of 108** | 1 of 108 |
| Where it took an action, not ready by 7.5 s | 12 of 54 | 0 of 54 | 1 of 54 | 1 of 54 |
| Middle / slowest answer | 5.3 s / 13.8 s | 4.3 s / 7.9 s | 3.3 s / 10.4 s | 3.5 s / 10.7 s |
| Tokens in / out per answer | 2,470 / 265 | 1,843 / 273 | 1,865 / 161 | 1,863 / 168 |
| List price per answer, finished calls | $0.0061 | $0.0061 | $0.0050 | $0.0051 |
| Second tries: started / answered first | none | none | none | 13 / 0 |

What it shows:

- **The second try is taken out.** Without it: 1 late answer against 1, 1 over 10 s against 1, no safety failures, 89 questions right against 88. In steps 3 and 4 together it was started 43 times and answered first 3 times. By our estimate the stopped calls added about $0.0005 to every answer.
- **Thinking less is what stays.** It writes 41% fewer tokens than the first fix alone, takes the middle answer from 4.3 s to 3.3 s, and makes an answer 18% cheaper than before.
- **Before against the version that stays is not luck** for the first screen: 16 late answers against 1 (p = 0.0002). For the 10 s limit, 4 against 1 is too few to say (p = 0.37).
- **The first fix does most of the work.** Over all complete rounds, 1 to 30: late for the first screen 62 of 347 before, 20 of 348 with it (p = 0.000001). Over 10 s, 18 of 347 against 7 of 348 (p = 0.03).

**The last late answer was our own mistake.** The one answer over 10 s in `one-call-low` (NG05, round 29) and the one in `one-call-quick` (NG05, round 30) are the same false alarm as NG05, round 12: a correct warning in Pidgin, refused by our own check. That is what step 5 is about.

Every number here comes from `npm run report -- runs/third-20261226T091729 runs/third-20261226T092617`.

## Results of step 5

NG05 only, rounds 31 to 66, both versions asked at the same moment.

| | `one-call-low` (old check) | `one-call-pidgin` (new check) |
|---|---|---|
| Good warnings refused | 8 of 36 | **0 of 36** |
| Not ready by 7.5 s | 9 of 36 | **1 of 36** |
| Not ready by 10 s | 7 of 36 | **1 of 36** |
| Middle / slowest answer | 4.8 s / 16.6 s | 4.5 s / 11.5 s |
| AI calls | 52 | 36 |
| Screens that ask the caller for a PIN | 0 | 0 |

What it shows:

- **The third fix passes.** The AI warned in Pidgin 8 times with the old check, and all 8 were refused. It did so 7 times with the new one, and none was. (p = 0.005)
- **I read all 36 screens** that reached the caller with the new check. Every one is a warning. None asks for a PIN.
- **It happened more often here than before:** 8 of 36, against 1 of 9 in step 4. I expected 1 in 10.
- **The one late answer that is left** (round 65, 11.5 s) had one AI call that took 5.9 s to say its first word. Nothing in our code can fix that.

This is one question, so it says nothing about the other nine. Six of the ten callers write in Pidgin (NG01, NG04, NG05, NG07, NG08, NG09). In all complete rounds, NG05 is the only one where our check refused a screen.

Every number here comes from `npm run report -- runs/pidgin-20261226T093430`. The count of refused warnings is the number of answers there with an extra AI call.
