# Tutor teaching

This eval plays short learning sessions against the tutor prompt and the real `learn` tool
schemas. An opening should teach one useful move in at most 50 words and three lines, or in one
visual, then offer three to five instant interactions. A new goal gets its map in that same turn.
For a returning learner, the tutor can open with a brief retrieval of due ideas.

The scripted learner can pass, skip or choose a distractor. A clean linked run should close the
step. A miss should lead to one contrast and a fresh run. A second miss should end with a useful
cue. The grader checks the saved step id, the submitted results, the order of visible messages,
the retry and the closing claim. A judge checks whether the rule is usable, the questions stay on
topic and the tutor gives away any answers. Only earlier reveals are available before each beat.

Other cases cover requests for an explanation alone, explicitly requested writing and proofs,
matching, drawings, code, visual explanations, side questions, reviews, profiles, map changes
and resuming work. The cases include controls for learning styles, overlong explanations and
asking for prose when a tap is enough.

Each sample runs your own `claude` or `codex` CLI, with your login, once per tutor turn, resuming
the same session. The tutor prompt plus the learner profile's section, composed by the same code
the adapters use, is Claude's system prompt and Codex's developer instructions. A stub MCP server
(`stub-mcp.ts`) offers the real `learn` tool descriptions, schemas and annotations from this
checkout and returns the real tool result text, or a case's canned search results; a search with
`allNotebooks` gets the case's wider ones, as the server would. A case that opens with a session
start gets the server's `openingBriefing` appended to it, as the server sends it: the map and its
states, and with a `briefing` record what earlier sessions recorded. Any other case with a `briefing`
record gets it in its first `get_outline` result instead. The scripted learner submits one trace per sequence and follows
preloaded work on success. A case with a `resume` record starts mid-session: the stub's log
holds that record, and the first turn gets the lesson state the server's `formatLessonState` writes
for it. Claude receives it through a SessionStart hook. Codex gets the same quoted
`external_lesson_state` context the adapter restores, prepended to the learner message for CLI
execution. Both run in fresh sessions with no earlier turns and no compaction summary.

The stub decodes calls with the tool’s codec and uses the server’s validators for drafts, plans
and verdicts. A linked first run saves its own plan step. The stub refuses invalid prompts,
answers that give away a later beat, unsupported text tasks, unknown steps and verdicts on
app-graded work. It also simulates a missing program for the coding cases.
Other server refusals, such as a retest of a problem that does not exist, are not simulated. A
refused call fails no sample, since the tutor retries, so the summary lists each case's refused
problems by reason and how often the first problem posed with a canvas was refused, for any reason:
a wording that costs a round trip shows there even when every sample passes.
A scripted learner (`learnerReply` in `grade.ts`) answers each card the way the case's persona
says, through aprende's own answer formatting, so runs differ only by what the tutor does. On a
canvas problem it saves a drawing made from the tutor's starter (`drawing.ts`), and the tutor gets
the server's summary of it with no picture, so a canvas case grades only what that summary shows
(labels and connections, and what was added, changed or deleted), never layout. The app refuses a
hand-in without its picture, so outside a give-up the tutor here reads "No picture of their drawing
was sent", a message the app never sends. The card hands in only the drawing, so every canvas check
also asks the judge whether any canvas problem's statement asks for words or values outside the
drawing, such as an explanation in the chat; labels and notes on the canvas are fine. A yes fails the
sample and no verdict makes it inconclusive. When you change that question, run
`pnpm tutor-teaching:typed-words-judge` (add `--rounds 3` to repeat each): it sends the statements in
`typed-words-judge.ts`, from real runs and review, to the real judge, prints each one it reads wrong,
and exits non-zero if any. It costs a few cents and is not part of CI.

Built-in tools are off, as are your settings and CLAUDE.md. Codex runs read-only, never asks for
approval and has its plan tool off, as the app runs it; unlike the app, web search is off too. Your
`config.toml` and rules are ignored, but Codex still loads your global `AGENTS.md`, skills and
plugins, so Codex scores can differ between machines. Each sample's Codex session is deleted when
the sample ends. The judge defaults to Claude. Set `--judge-provider codex` for a Codex judge. Codex runs at high effort in either role.

Each results row with an accepted task reports `firstAttemptMs`, from launching the first tutor
turn to the stub accepting its first question, sequence or problem. This includes CLI startup
and any refused calls. It does not measure rendering in the app.

## Run

```sh
cd evals
pnpm tutor-teaching --case direct-practice-no-essay --samples 1 --out runs/check
pnpm tutor-teaching --out runs/haiku
pnpm tutor-teaching --model claude-opus-5-5 --out runs/opus
pnpm tutor-teaching --provider codex --judge-provider codex --case broad-wish-to-independent-use --out runs/codex
```

- Flags: `--provider claude|codex` (default `claude`), `--model` (default `claude-haiku-5-5`, or
  `gpt-6-luna` for Codex), `--codex-bin <path>` (default `CODEX_BIN`, then `codex` on `PATH`),
  `--judge-model` (defaults to the chosen judge provider’s model, using the tutor model when both are Codex),
  `--case <id>` (repeatable), `--samples <n>` (default 3; a case fails when half or more fail),
  `--concurrency <n>` (default 4), `--no-lesson-state` (a resumed case without its lesson state,
  for the fails-before baseline).
- Baseline on older text: save the `DEFAULT_TUTOR_PROMPT` export of
  `git show main:apps/server/src/learning/tutorPrompt.ts` alone in `runs/old/tutorPrompt.ts` (the
  whole file imports modules that are not there), then add `--prompt-module runs/old/tutorPrompt.ts`, and
  `--no-profile-section` when the old app had no profile. The tools stay this checkout's.
- Cost: runs count against your Claude or ChatGPT plan, not an API key. Codex reports tokens, not
  dollars, so the summary only prices Claude calls. A full run is every case at three samples, several
  hundred CLI turns, so run the cases a change touches with `--case`.

## Add a case

Cases are in `cases.ts`. Each has a persona (the scripted learner), the saved profile, a turn cap,
and a check: a rule over the tool calls, or a question for the judge model in `grade.ts`. `run.test.ts`
covers the grader and the scripted learner; extend it when you add a check.

| Model            | Notes                                     |
| ---------------- | ----------------------------------------- |
| claude-haiku-5-5 | Default; cheapest tutor model             |
| claude-opus-5-5  | One full run before merging               |
| gpt-6-luna       | Codex default; works with a ChatGPT login |
