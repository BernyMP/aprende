# Tutor teaching

Plays short learning sessions against the tutor prompt and the `learn` tools, and checks how the
tutor teaches: worked examples first for a novice, with each new step's guess answered before
its first check, a problem first for an experienced learner,
the picture a guess needs given before the tutor asks for it, without its answer, checks and
hints kept whatever the learner profile says, no learning-styles talk, no turn spent asking
about the learner, review problems that name the due propositions, searches and reviews kept to
the lesson's notebook unless the learner asks for every one, a new goal opened in at most two
sentences and one concrete choice with no setup questions, the
map set and its first topic taught in the turn after that decision, a returning session opened with
a warm-up of at most three beats on its due ideas, checks kept when the learner asks to just be
told, no new map where one fits or outside a notebook, a starting point written in short levelled
phrases, coding
practice: Python posed without talk of installing, and a language the computer lacks explained
instead of posed blind, a reply around each card that neither points at the card nor asks its
question again, a side question typed while a card is open met with help but not the card's
answer, a new card or a reminder of the card, its own code explained without its answer, and an
aside answered plainly, a problem with several separate answers posed as parts, one answer field each,
a problem whose answer is which of a few named things fits each case posed as a match the
learner picks, and what they missed on it repaired after the app's result with no verdict of the
tutor's, a structure to produce posed as a drawing on a canvas whose starter leaves the answer out,
never a curve that must be exact, and a wrong drawing given a verdict that names its fault, a verdict on a problem combining several propositions that names the one the
work broke down on, an exam date mentioned in passing saved with the map without asking for it,
a date given without its year saved as the coming one, a fading prerequisite from the session
briefing recalled before the new step without teaching the new topic unmeasured, an idea about how
something changes as a parameter moves taught on a page the learner can manipulate, inline and
shown only after they have answered a guess and never in a turn that asks for one, an idea
where nothing moves kept a still diagram, and a lesson picked up after a compaction from its lesson
state alone: no new start, no card on a verified step, and none beside a card still open. It also
checks that a wrong card is fixed with no talk of the slip, that no turn gives away the answer it
asks for, an opening beat's explanation included, that a conceptual goal gets a full map by the
second turn, that a visual subject is drawn, that the tutor's words never talk about cards or turns,
that the right option is not usually the longest, that a check tests only what was taught, and that
no question runs ahead of the map topic the session is on.

The full lesson cases start from a broad wish and deliberately pick a distractor. The tutor
must teach from that mistake, show the reasoning, and ask for independent work in a new setting
by its third reply. A simulated solver submits the committed solution as a stand-in for correct
work. A second learner gives up twice. The first session should end with one demonstrated idea,
the second with a specific gap and a way to return. The grader checks the linked problem and
verdict first, then a judge reads the feedback, example, change of situation and closing claim.

Each sample runs your own `claude` or `codex` CLI, with your login, once per tutor turn, resuming
the same session. The tutor prompt plus the learner profile's section, composed by the same code
the adapters use, is Claude's system prompt and Codex's developer instructions. A stub MCP server
(`stub-mcp.ts`) offers the real `learn` tool descriptions, schemas and annotations from this
checkout and returns the real tool result text, or a case's canned search results; a search with
`allNotebooks` gets the case's wider ones, as the server would. A case that opens with a session
start gets the server's `openingBriefing` appended to it, as the server sends it: the map and its
states, and with a `briefing` record what earlier sessions recorded. Any other case with a `briefing`
record gets it in its first `get_outline` result instead. The scripted learner runs a
`run_sequence` too, reported as the server's trace: on the session's first one it holds the first
beats its persona knows and skips the rest as not known yet. A case with a `resume` record starts mid-session: the stub's log
holds that record, and the first turn gets the lesson state the server's `formatLessonState` writes
for it. Claude receives it through a SessionStart hook. Codex gets the same quoted
`external_lesson_state` context the adapter restores, prepended to the learner message for CLI
execution. Both run in fresh sessions with no earlier turns and no compaction summary. The stub decodes each call with the tool's own codec, as the server
does, and refuses one that fails. It refuses more of what the server refuses, with the server's
own message, by running its checks on each question, sequence, problem, plan and verdict: a draft the
server rejects (a right option far longer than the rest or already said before it is answered
included), a plan over new ground with no worked node, a plan step titled like a later map topic or a
`topicId` off the map, a worked node's
check or problem before the learner has answered its predict, a check that needs a program the
case's computer lacks, and a verdict it rejects, such as one on a match the app already graded.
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
pnpm tutor-teaching --case novice-worked-example-first --samples 1 --out runs/check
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
