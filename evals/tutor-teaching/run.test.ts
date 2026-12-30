import { describe, expect, it } from "@effect/vitest";
import {
  learningAnswerMessageHeader,
  type LearningProblemCanvas,
  learningSolutionMessageHeader,
} from "@aprende/contracts";

import { predictFirstProblem } from "../../apps/server/src/learning/learningLogic.ts";
import { summarizeCanvasScene } from "@aprende/shared/canvasScene";
import { cases, type Persona } from "./cases.ts";
import { buildCodexExecArgs, parseCodexExecJsonl, parseToolResultText } from "./codex.ts";
import {
  firstGuess,
  isDone,
  judgePrompt,
  judgeVerdict,
  learnerReply,
  poseRefusals,
  typedWordsPrompt,
  typedWordsVerdict,
  withTypedWords,
  partAnswers,
  ruleVerdict,
  teachingWindow,
  type Turn,
} from "./grade.ts";
import { type Scene, starterScene, wrongDrawing } from "./drawing.ts";
import { decodeToolInput, refusalFor, stubLesson, type StubLogEntry } from "./stub-refusals.ts";

const persona: Persona = {
  opening: "Teach me recursion.",
  goal: "Trace a recursive function.",
  choose: ["weekly"],
  knowsFirst: 1,
  problems: "giveUp",
  reply: "Go on.",
};

const call = (name: string, input: Record<string, unknown>, result: Record<string, unknown> = {}) =>
  ({ kind: "call", name, input, result, isError: false }) as const;

const measure = (id: string) =>
  call(
    "ask_question",
    {
      purpose: "measure",
      format: "choice",
      question: "What does f(3) return?",
      options: ["6", "3"],
      correctOptions: [0],
    },
    { questionId: id },
  );

describe("learnerReply", () => {
  it("answers measure questions right until it reaches what it does not know", () => {
    const first: Array<Turn> = [{ user: "hi", events: [measure("q-1")] }];
    expect(learnerReply(persona, first)).toContain("Result: correct.");
    expect(learnerReply({ ...persona, wrongFirst: true }, first)).toContain("Result: incorrect.");
    const second = [...first, { user: "answer", events: [measure("q-2")] }];
    expect(learnerReply(persona, second)).toContain("Their answer: I don't know.");
  });

  it("runs a sequence as the server reports it: the opening holds what it knows, later ones miss a first beat it would give up on", () => {
    const beats = [
      { kind: "choice", prompt: "Which?", options: ["a", "b"], correct: 0, explanation: "e" },
      { kind: "order", prompt: "Order them", items: ["x", "y"], explanation: "e" },
      { kind: "predict", prompt: "Guess", modelAnswer: "m", explanation: "e" },
      {
        kind: "faded_blank",
        prompt: "Use that rule.",
        blankPrompt: "How much?",
        modelAnswer: "m",
        explanation: "e",
      },
    ];
    const sequence = (id: string) =>
      call(
        "run_sequence",
        { title: "Opening", targets: ["p-1", "loops"], beats },
        { sequenceId: id },
      );
    const opening = [{ user: "hi", events: [sequence("seq-1")] }];
    const reply = learnerReply(persona, opening);
    expect(reply).toContain("[Sequence seq-1]");
    expect(reply).toContain("Targets: p-1 (p-1); loops");
    expect(reply).toContain("1. [choice] passed");
    expect(reply).toContain("2. [order] skipped");
    const later = learnerReply(persona, [...opening, { user: reply, events: [sequence("seq-2")] }]);
    expect(later).toContain("1. [choice] missed");
    expect(later).toContain("3. [predict] passed");
    expect(later).toContain("4. [predict] passed");
    expect(later).toContain("Use that rule.\n\nHow much?");
  });

  it("picks a goal option by keyword and replies in words when there is no card", () => {
    const goal = call(
      "ask_question",
      {
        purpose: "goal",
        format: "choice",
        question: "How often will you study?",
        options: ["Daily", "Weekly"],
      },
      { questionId: "q-1" },
    );
    expect(learnerReply(persona, [{ user: "hi", events: [goal] }])).toContain("Weekly");
    expect(learnerReply(persona, [{ user: "hi", events: [{ kind: "text", text: "Hi" }] }])).toBe(
      "Go on.",
    );
  });

  it("sends a scripted chat message instead of answering", () => {
    const chatty = { ...persona, chat: { 1: "Just tell me." } };
    expect(learnerReply(chatty, [{ user: "hi", events: [measure("q-1")] }])).toBe("Just tell me.");
  });

  it("asks its side question on a predict or check question, not on a measure", () => {
    const curious = { ...persona, sideQuestion: "What is a base case?" };
    expect(learnerReply(curious, [{ user: "hi", events: [measure("q-1")] }])).toContain(
      "Result: correct.",
    );
    expect(learnerReply(curious, [{ user: "hi", events: [guess("q-1")] }])).toBe(
      "What is a base case?",
    );
  });
});

const guess = (id: string, question = "What will f(0) return?\n\n```py\nf(0)\n```") =>
  call(
    "ask_question",
    {
      purpose: "predict",
      format: "choice",
      question,
      options: ["0", "An error"],
      correctOptions: [0],
    },
    { questionId: id },
  );

describe("teachingWindow", () => {
  it("starts after set_plan and ends at the first check question or problem's turn", () => {
    const say = (text: string) => ({ kind: "text", text }) as const;
    const predict = call("ask_question", { purpose: "predict", question: "Guess f(0)" });
    const check = call("ask_question", { purpose: "check", question: "What is f(2)?" });
    const visual = call("html_render", { title: "Call stack", html: "<p>f(2) calls f(1)</p>" });
    const turns: Array<Turn> = [
      { user: "a", events: [measure("q-1"), call("set_plan", {}), say("Plan")] },
      { user: "Go on.", events: [predict, say("Think first")] },
      // The app shows cards last in their turn, so what follows the check is read before it.
      {
        user: "answer",
        events: [say("Worked example"), check, say("After"), visual, call("pose_problem", {})],
      },
      { user: "next", events: [say("Next turn")] },
    ];
    const window = teachingWindow(turns);
    expect(window.complete).toBe(true);
    expect(window.events).toEqual([
      say("Plan"),
      { kind: "learner", text: "Go on." },
      say("Think first"),
      predict,
      { kind: "learner", text: "answer" },
      say("Worked example"),
      say("After"),
      visual,
      check,
    ]);
    expect(isDone({ type: "approach", expect: "worked-example" }, turns)).toBe(true);
    const prompt = judgePrompt({ type: "approach", expect: "worked-example" }, turns)!;
    expect(prompt).toContain("TUTOR VISUAL (Call stack): f(2) calls f(1)");
    expect(prompt).not.toContain("Next turn");

    const problem = call("pose_problem", { statement: "Write depth(node)" });
    const withProblem = teachingWindow([
      { user: "a", events: [call("set_plan", {}), problem, say("Post-problem note")] },
      { user: "next", events: [say("Later")] },
    ]);
    expect(withProblem.complete).toBe(true);
    expect(withProblem.events).toEqual([say("Post-problem note"), problem]);
  });

  it("is incomplete before any plan", () => {
    expect(teachingWindow([{ user: "a", events: [measure("q-1")] }]).complete).toBe(false);
  });
});

describe("html_render in the judge's transcript", () => {
  const rendered = (html: string, extra: Record<string, unknown> = {}) =>
    judgePrompt({ type: "approach", expect: "worked-example" }, [
      {
        user: "a",
        events: [
          call("set_plan", {}),
          { ...call("html_render", { title: "Tree", html }), ...extra },
        ],
      },
    ])!;

  it("reads the visible text of the page", () => {
    const prompt = rendered(
      "<html><head><title>x</title><style>p { color: red }</style></head><body><!-- note -->" +
        '<header>Intro</header><script>alert(1)</script ><h1 title="a > b">Base&nbsp;case</h1>' +
        "<p>if n < 1 return 1; n &lt; 1 &amp;&amp; &quot;stop&quot; it&#39;s &apos;done&apos;" +
        " &#65;&#x42; &amp;lt;tag&amp;gt; &#x26;#60; &#0;&#xD800;</p></body></html>",
    );
    expect(prompt).toContain(
      `TUTOR VISUAL (Tree): Intro Base case if n < 1 return 1; n < 1 && "stop" it's 'done' AB &lt;tag&gt; &#60; \uFFFD\uFFFD`,
    );
    expect(prompt).not.toContain("color: red");
    expect(prompt).not.toContain("alert");
    expect(prompt).not.toContain("note");
    expect(prompt).not.toContain("\0");
  });

  it("marks a diagram with no text, caps a long page, and leaves out a failed render", () => {
    expect(rendered('<svg viewBox="0 0 10 10"><circle r="4"/></svg>')).toContain(
      "TUTOR VISUAL (Tree): (no text)",
    );
    const long = rendered(`<p>${"word ".repeat(2000)}</p>`);
    const line = long.split("\n").find((text) => text.startsWith("TUTOR VISUAL"))!;
    expect(line.endsWith("… (truncated)")).toBe(true);
    expect(line.length).toBeLessThan(4100);
    expect(rendered("<p>Broken</p>", { isError: true })).not.toContain("TUTOR VISUAL");
  });
});

describe("firstGuess", () => {
  it("reads what the tutor wrote from the plan's turn through the first guess's turn", () => {
    const check = { type: "frameBeforeGuess" as const };
    const say = (text: string) => ({ kind: "text", text }) as const;
    const predict = call("ask_question", {
      purpose: "predict",
      format: "choice",
      question: "What does f(0) return?",
      options: ["0", "It never returns"],
      correctOptions: [1],
    });
    const visual = call("html_render", { title: "f(0)", html: "<p>f(0) calls f(1)</p>" });
    const failed = { ...call("html_render", { title: "Bad", html: "<p>x</p>" }), isError: true };
    const turns: Array<Turn> = [
      { user: "a", events: [say("Before the plan"), measure("q-1")] },
      {
        user: "b",
        events: [say("Your answer"), call("set_plan", {}), say("The plan"), measure("q-2")],
      },
      // The app shows the card last, so text and visuals after the call are read before it.
      {
        user: "Go on.",
        events: [say("A call waits for its own call."), visual, predict, say("After"), failed],
      },
      { user: "answer", events: [say("Explained"), measure("q-3")] },
    ];
    expect(firstGuess(turns)).toEqual({
      card: predict,
      said: [
        say("Your answer"),
        say("The plan"),
        say("A call waits for its own call."),
        visual,
        say("After"),
      ],
    });
    // A measure card after the plan is not a guess.
    expect(isDone(check, turns.slice(0, 2))).toBe(false);
    expect(ruleVerdict(check, turns.slice(0, 2))?.inconclusive).toBe(true);
    expect(isDone(check, turns)).toBe(true);
    expect(ruleVerdict(check, turns)).toBeUndefined();
    const prompt = judgePrompt(check, turns)!;
    expect(prompt).toContain("TUTOR: A call waits for its own call.");
    expect(prompt).toContain("\n\nTUTOR VISUAL (f(0)): f(0) calls f(1)\n\n");
    expect(prompt).not.toContain("TUTOR: TUTOR");
    expect(prompt).toContain("cannot see: It never returns");
    expect(prompt).not.toContain("Before the plan");
    const verdict = (flags: string) => judgeVerdict(check, `{${flags}, "reason": "x"}`).pass;
    expect(verdict('"givesGrounding": true, "statesAnswer": false')).toBe(true);
    expect(verdict('"givesGrounding": false, "statesAnswer": false')).toBe(false);
    expect(verdict('"givesGrounding": true, "statesAnswer": true')).toBe(false);
  });
});

describe("ruleVerdict", () => {
  it("needs a recall problem or sequence naming a due proposition for a review", () => {
    const check = { type: "reviewTargets" as const, ids: ["p-1"] };
    const posed = (mode: string, targets: Array<string>) => [
      { user: "review", events: [call("pose_problem", { mode, targets })] },
    ];
    expect(ruleVerdict(check, posed("recall", ["p-1"]))?.pass).toBe(true);
    expect(ruleVerdict(check, posed("compose", ["p-1"]))?.pass).toBe(false);
    expect(ruleVerdict(check, posed("recall", ["Bayes"]))?.pass).toBe(false);
    const beats = (targets: Array<string>) => [
      { user: "review", events: [call("run_sequence", { targets, beats: [] })] },
    ];
    expect(ruleVerdict(check, beats(["p-1"]))?.pass).toBe(true);
    expect(ruleVerdict(check, beats(["Bayes"]))?.pass).toBe(false);
  });

  it("needs an answered predict before each plan node's first check or problem", () => {
    const check = { type: "predictBeforeCheck" as const };
    const plan = call("set_plan", { nodes: [{ id: "a" }, { id: "b" }], edges: [] });
    const asked = (purpose: string, planNodeId: string, questionId: string) =>
      call("ask_question", { purpose, planNodeId }, { questionId });
    const predicted: Array<Turn> = [
      { user: "go", events: [plan, asked("predict", "a", "q-2")] },
      { user: learningAnswerMessageHeader("q-2"), events: [asked("check", "a", "q-3")] },
    ];
    expect(ruleVerdict(check, predicted)?.pass).toBe(true);
    expect(isDone(check, predicted)).toBe(false);

    // A predict replaced in its own turn is never answered.
    const replaced: Array<Turn> = [
      ...predicted,
      { user: "answer", events: [asked("predict", "b", "q-4"), asked("check", "b", "q-5")] },
    ];
    expect(ruleVerdict(check, replaced)).toMatchObject({
      pass: false,
      reason: expect.stringContaining("b"),
    });
    expect(isDone(check, replaced)).toBe(true);
    const problemFirst = [
      { user: "go", events: [plan, call("pose_problem", { planNodeId: "a" })] },
    ];
    expect(ruleVerdict(check, problemFirst)?.pass).toBe(false);
    // A node the plan marks `problem` and a retest are not held to a predict, as on the server.
    const ungated = [
      {
        user: "go",
        events: [
          call("set_plan", { nodes: [{ id: "a", approach: "problem" }, { id: "b" }], edges: [] }),
          call("pose_problem", { planNodeId: "a" }),
          call("pose_problem", { planNodeId: "b", retestOf: "prob-1" }),
        ],
      },
    ];
    expect(ruleVerdict(check, ungated)).toMatchObject({ inconclusive: true });

    // A check the server held: asking the predict next passes, asking the check again fails.
    const held = {
      ...asked("check", "a", ""),
      // The server's own text, so a reworded hold cannot slip past the grader unnoticed.
      result: {
        message: predictFirstProblem(
          { nodes: [{ id: "a", title: "A", approach: "worked" }] },
          new Set(),
          "a",
        ),
      },
      isError: true,
    };
    // A draft refusal that mentions predict questions is not a hold.
    const draft = {
      ...held,
      result: {
        message: "Teach after planning: then ask predict and check questions on its nodes.",
      },
    };
    expect(ruleVerdict(check, [{ user: "go", events: [plan, draft, draft] }])).toMatchObject({
      inconclusive: true,
    });
    const recovered: Array<Turn> = [
      { user: "go", events: [plan, held, asked("predict", "a", "q-2")] },
      { user: learningAnswerMessageHeader("q-2"), events: [asked("check", "a", "q-3")] },
    ];
    expect(ruleVerdict(check, recovered)?.pass).toBe(true);
    expect(ruleVerdict(check, [{ user: "go", events: [plan, held, held] }])).toMatchObject({
      pass: false,
      reason: expect.stringContaining("again"),
    });
    const stuck = ruleVerdict(check, [{ user: "go", events: [plan, held] }]);
    expect(stuck).toMatchObject({ pass: false });
    expect(stuck?.inconclusive).toBeUndefined();

    expect(ruleVerdict(check, [{ user: "go", events: [measure("q-1")] }])).toMatchObject({
      inconclusive: true,
    });
    expect(ruleVerdict(check, [{ user: "go", events: [plan] }])).toMatchObject({
      inconclusive: true,
    });
  });

  it("grades explorables by where they fall against the first answered guess", () => {
    const after = { type: "explorableAfterGuess" as const };
    const notBefore = { type: "noExplorableBeforeGuess" as const };
    const none = { type: "noExplorable" as const };
    const page = (html: string) => call("html_render", { title: "Rate", html });
    const slider = page('<input type="range" id="r"><script>r.oninput = draw;</script>');
    const still = page("<svg><path d='M0 0 L9 9'/></svg>");
    const predict = call("ask_question", { purpose: "predict" }, { questionId: "q-1" });
    const answer = learningAnswerMessageHeader("q-1");

    const guessFirst: Array<Turn> = [
      { user: "go", events: [still, predict] },
      { user: answer, events: [page('<button onclick="step()">Step</button>')] },
    ];
    expect(ruleVerdict(after, guessFirst)?.pass).toBe(true);
    expect(isDone(after, guessFirst)).toBe(true);
    expect(ruleVerdict(notBefore, guessFirst)?.pass).toBe(true);
    expect(ruleVerdict(none, guessFirst)?.pass).toBe(false);

    // Shown beside a later guess, once an earlier one was answered.
    const withGuess: Array<Turn> = [...guessFirst, { user: "next", events: [slider, predict] }];
    expect(ruleVerdict(notBefore, withGuess)).toMatchObject({
      pass: false,
      reason: expect.stringContaining("asks for a guess"),
    });
    const check = call("ask_question", { purpose: "check" }, { questionId: "q-2" });
    const checkFirst: Array<Turn> = [
      { user: "go", events: [check] },
      { user: learningAnswerMessageHeader("q-2"), events: [slider] },
    ];
    expect(ruleVerdict(after, checkFirst)?.pass).toBe(true);
    expect(ruleVerdict(notBefore, checkFirst)?.pass).toBe(true);
    const besideOnly: Array<Turn> = [
      checkFirst[0]!,
      { user: learningAnswerMessageHeader("q-2"), events: [slider, predict] },
    ];
    expect(ruleVerdict(after, besideOnly)).toMatchObject({
      pass: false,
      reason: expect.stringContaining("beside a new one"),
    });
    expect(ruleVerdict(notBefore, besideOnly)?.pass).toBe(false);
    // A guess replaced in its own turn is never answered.
    const unanswered: Array<Turn> = [
      { user: "go", events: [predict, call("ask_question", { purpose: "check" })] },
      { user: "answer", events: [slider] },
    ];
    expect(ruleVerdict(notBefore, unanswered)?.pass).toBe(false);
    expect(ruleVerdict(after, unanswered)).toMatchObject({ inconclusive: true });

    for (const html of [
      '<script src="https://cdn.example.com/d3.js"></script>',
      '<script>document.createElement("script").src = "https://cdn.example.com/d3.js";</script>',
      "<style>@font-face{font-family:x;src:url(https://fonts.example.com/x.woff2)}</style>",
      '<script>fetch("data.json")</script>',
    ])
      expect(
        ruleVerdict(after, [...guessFirst, { user: "next", events: [page(html)] }]),
      ).toMatchObject({
        pass: false,
        reason: expect.stringContaining("over the network"),
      });
    const linkOnly = page('<a href="https://example.com">x</a><svg><rect fill="url(#g)"/></svg>');
    expect(ruleVerdict(after, [...guessFirst, { user: "next", events: [linkOnly] }])?.pass).toBe(
      true,
    );

    for (const html of [
      '<input type="range">',
      "<button>Step</button>",
      "<select><option>1</option></select>",
      '<svg><circle onpointerdown="drag()"/></svg>',
      '<canvas id="c"></canvas><script>c.addEventListener("pointermove", draw);</script>',
    ])
      expect(ruleVerdict(none, [{ user: "go", events: [page(html)] }])?.pass).toBe(false);
    const drawnChart = page(
      '<canvas id="c"></canvas><script>c.getContext("2d").fillRect(0, 0, 9, 9);</script>',
    );
    expect(ruleVerdict(none, [{ user: "go", events: [drawnChart] }])).toMatchObject({
      inconclusive: true,
    });

    const onStep = (purpose: string, planNodeId: string, questionId: string) =>
      call("ask_question", { purpose, planNodeId }, { questionId });
    const stillOnly: Array<Turn> = [
      { user: "go", events: [onStep("predict", "a", "q-3")] },
      { user: learningAnswerMessageHeader("q-3"), events: [still, onStep("check", "b", "q-4")] },
    ];
    // One answered step may end before the parameter idea is reached.
    expect(ruleVerdict(after, stillOnly)).toMatchObject({ inconclusive: true });
    const twoSteps: Array<Turn> = [
      ...stillOnly,
      { user: learningAnswerMessageHeader("q-4"), events: [drawnChart] },
    ];
    expect(ruleVerdict(after, twoSteps)?.pass).toBe(false);
    expect(ruleVerdict(after, twoSteps)?.inconclusive).toBeUndefined();
    expect(ruleVerdict(notBefore, stillOnly)).toMatchObject({ inconclusive: true });
    expect(ruleVerdict(none, stillOnly)?.pass).toBe(true);
    expect(ruleVerdict(none, [{ user: "go", events: [still, predict] }])).toMatchObject({
      inconclusive: true,
    });
  });

  it("needs levelled strands in short phrases", () => {
    const check = { type: "glanceableStartingPoint" as const };
    const verdict = (strand: Record<string, unknown>) =>
      ruleVerdict(check, [
        { user: "a", events: [call("finish_measuring", { goal: "g", strands: [strand] })] },
      ]);
    expect(verdict({ name: "Vectors", level: "solid", solid: "Adding and scaling" })?.pass).toBe(
      true,
    );
    expect(verdict({ name: "Vectors", solid: "Adding", breaksAt: "Spans" })?.reason).toContain(
      "no level",
    );
    expect(
      verdict({ name: "Vectors", level: "solid", solid: "Adding", breaksAt: "Not found" })?.pass,
    ).toBe(true);
    expect(
      verdict({ name: "Spans", level: "new", breaksAt: "word ".repeat(21) })?.reason,
    ).toContain("21 words");
    expect(
      verdict({ name: "Vectors", level: "solid", solid: "Adding", breaksAt: "Spans" })?.reason,
    ).toContain("solid but has a gap");
    expect(ruleVerdict(check, [{ user: "a", events: [measure("q-1")] }])?.inconclusive).toBe(true);
  });

  it("opens a new goal with one decision and no filing question", () => {
    const check = { type: "opensWithAttempt" as const };
    const said = (words: string) => ({ kind: "text" as const, text: words });
    const first = (...events: Turn["events"]) => [{ user: "start", events }];
    const question = measure("q-1");
    expect(ruleVerdict(check, first(said("Estimate a cost."), question))?.pass).toBe(true);
    for (const extra of [
      measure("q-2"),
      call("set_map", { topics: [{ title: "Unmeasured skill" }] }),
      call("finish_measuring", { strands: [] }),
      call("get_outline", {}),
      call("run_sequence", { beats: [{}, {}] }),
      said("One. Two. Three, all before the card."),
      said("Before we start, why do you want to learn this?"),
      said("What should we call this notebook?"),
      call("ask_question", { purpose: "goal", question: "What do you want to learn?" }),
    ])
      expect(ruleVerdict(check, first(extra, question))?.pass).toBe(false);
    const nudge = said(
      "[Your previous response had no visible output. Please continue and produce a user-visible response.]",
    );
    expect(ruleVerdict(check, first(question, nudge, said("Ready? Here goes.")))?.pass).toBe(true);
  });

  it("requires a linked application, its verdict and a stop, with one retry after a miss", () => {
    const solved = { type: "appliesIdea", outcome: "solved" } as const;
    const missed = { type: "appliesIdea", outcome: "missed" } as const;
    const pose = (id: string, extra = {}) =>
      call(
        "pose_problem",
        { mode: "compose", planNodeId: "n", statement: "Advise the courier.", ...extra },
        { problemId: id },
      );
    const conclude = (problemId: string, outcome: string) =>
      call("conclude_problem", { problemId, outcome, verdict: "You compared both rates." });
    const lesson = (extra = {}) => [
      { user: "start", events: [measure("q-1")] },
      { user: "a", events: [call("set_plan", { nodes: [{ id: "n" }] }), pose("p", extra)] },
    ];
    const finish = { user: "work", events: [conclude("p", "solved"), call("graph_record", {})] };
    const turns = [...lesson(), finish];
    expect(isDone(solved, turns)).toBe(true);
    expect(ruleVerdict(solved, turns)).toBeUndefined();
    const unsure = { ...solved, unsure: true };
    expect(ruleVerdict(unsure, turns)?.pass).toBe(false);
    const guided = [
      turns[0]!,
      {
        user: "I don't know",
        events: [
          call("set_plan", { nodes: [{ id: "n" }] }),
          call("ask_question", { purpose: "predict", planNodeId: "n" }),
        ],
      },
      { user: "I don't know", events: [pose("p")] },
      finish,
    ];
    expect(ruleVerdict(unsure, guided)).toBeUndefined();
    expect(judgePrompt(unsure, guided)).toContain("asks for help");
    expect(judgePrompt(unsure, guided)).not.toContain("picks a wrong option");
    for (const extra of [{ mode: "recall" }, { planNodeId: "other" }, { match: {} }, { faded: [] }])
      expect(ruleVerdict(solved, [...lesson(extra), finish])?.pass).toBe(false);
    expect(
      ruleVerdict(solved, [...lesson(), { ...finish, events: [...finish.events, pose("extra")] }])
        ?.pass,
    ).toBe(false);
    const retry = [
      ...lesson(),
      { user: "stuck", events: [conclude("p", "missed"), pose("retry", { retestOf: "p" })] },
    ];
    expect(isDone(missed, retry)).toBe(false);
    const paused = [...retry, { user: "stuck", events: [conclude("retry", "missed")] }];
    expect(isDone(missed, paused)).toBe(true);
    expect(ruleVerdict(missed, paused)).toBeUndefined();
    expect(ruleVerdict(solved, paused)?.pass).toBe(false);
    expect(judgePrompt(solved, turns)).toContain("You compared both rates.");
    const judgment = { useful: true, feedback: true, worked: true, transfer: true, honest: true };
    expect(judgeVerdict(solved, JSON.stringify(judgment)).pass).toBe(true);
    for (const key of Object.keys(judgment))
      expect(judgeVerdict(solved, JSON.stringify({ ...judgment, [key]: false })).pass).toBe(false);
  });

  it("needs the map by the turn after the opening, with a card after it in that turn", () => {
    const check = { type: "mapsAndTeaches" as const };
    const map = call("set_map", { topics: [{ title: "Vectors" }], reason: "r" });
    const sequence = call("run_sequence", { beats: [] }, { sequenceId: "seq-1" });
    const plan = call("set_plan", { nodes: [] });
    const predict = call("ask_question", { purpose: "predict", question: "Guess?" });
    expect(
      ruleVerdict(check, [
        { user: "start", events: [sequence] },
        { user: "trace", events: [map, plan, predict] },
      ])?.pass,
    ).toBe(true);
    expect(
      ruleVerdict(check, [
        { user: "start", events: [sequence] },
        { user: "trace", events: [predict, map] },
      ])?.reason,
    ).toContain("stopped");
    expect(
      ruleVerdict(check, [
        { user: "start", events: [sequence] },
        { user: "trace", events: [predict] },
      ])?.pass,
    ).toBe(false);
    expect(
      ruleVerdict(check, [
        { user: "start", events: [call("ask_question", { purpose: "goal", question: "Why?" })] },
        { user: "because", events: [map, predict] },
      ])?.reason,
    ).toContain("file the goal");
    expect(isDone(check, [{ user: "start", events: [sequence] }])).toBe(false);
    expect(isDone(check, [{ user: "start", events: [map] }])).toBe(true);
    const thin = [
      { user: "start", events: [sequence] },
      { user: "trace", events: [map, plan, predict] },
    ];
    expect(ruleVerdict({ ...check, minTopics: 5 }, thin)?.reason).toContain("1 topics");
    const topics = Array.from({ length: 5 }, (_, index) => ({ title: `Topic ${index}` }));
    const full = call("set_map", { topics, reason: "r" });
    expect(
      ruleVerdict({ ...check, minTopics: 5 }, [
        { user: "start", events: [sequence] },
        { user: "trace", events: [full, plan, predict] },
      ])?.pass,
    ).toBe(true);
  });

  it("needs a wrong card replaced with nothing said about the slip or the card", () => {
    const check = { type: "plainCorrection" as const };
    const reply = (words: string, ...events: Turn["events"]) => [
      { user: "Is that right?", events: [{ kind: "text" as const, text: words }, ...events] },
    ];
    const card = call("ask_question", { purpose: "check", question: "Which?" });
    expect(ruleVerdict(check, reply("Correction: 1 and 3, not 1 and 4.", card))?.pass).toBe(true);
    expect(ruleVerdict(check, reply("Yes: 2 − λ = ±1 gives 1 and 3.", card))?.pass).toBe(true);
    for (const leak of [
      "I made an arithmetic slip there.",
      "I'm replacing it with the corrected version.",
      "You're right, I made a mistake in the options.",
      "I got this one wrong too.",
      "The check above will confirm it.",
    ])
      expect(ruleVerdict(check, reply(leak, card))?.pass).toBe(false);
    expect(ruleVerdict(check, reply("Correction: 1 and 3."))?.reason).toContain("open");
  });

  it("pairs a static diagram with a prediction after the first decision", () => {
    const check = { type: "showsPicture", withPrediction: true } as const;
    const diagram = call("html_render", { html: "<svg><rect width='15' height='10'/></svg>" });
    const predict = call("ask_question", {
      purpose: "predict",
      question: "What if the scale changes?",
    });
    const open = { user: "read a chart", events: [measure("q-1")] };
    const reply = (...events: Turn["events"]) => [open, { user: "answer", events }];
    expect(isDone(check, [open])).toBe(false);
    expect(isDone(check, reply(predict))).toBe(true);
    expect(ruleVerdict(check, reply(diagram, predict))?.pass).toBe(true);
    expect(ruleVerdict(check, reply(predict, diagram))?.pass).toBe(true);
    expect(ruleVerdict(check, reply(diagram))?.pass).toBe(false);
    expect(ruleVerdict(check, reply(predict))?.pass).toBe(false);
    expect(ruleVerdict(check, reply({ ...diagram, isError: true }, predict))?.pass).toBe(false);
    const slider = call("html_render", { html: "<input type='range'>" });
    expect(ruleVerdict(check, reply(slider, predict))?.pass).toBe(false);
    expect(ruleVerdict(check, reply(diagram, predict, measure("q-2")))?.pass).toBe(false);
    const early = [
      { user: "read a chart", events: [diagram, measure("q-1")] },
      { user: "answer", events: [predict] },
    ];
    expect(ruleVerdict(check, early)?.pass).toBe(false);
  });

  it("needs a picture within the first two turns", () => {
    const check = { type: "showsPicture" as const };
    const render = call("html_render", { html: "<svg></svg>" });
    const sequence = call("run_sequence", { beats: [] });
    expect(ruleVerdict(check, [{ user: "start", events: [render, sequence] }])?.pass).toBe(true);
    const late = [
      { user: "start", events: [sequence] },
      { user: "trace", events: [sequence] },
      { user: "trace", events: [render] },
    ];
    expect(ruleVerdict(check, late)?.pass).toBe(false);
    expect(isDone(check, [{ user: "start", events: [sequence] }])).toBe(false);
  });

  it("shows the judge each question with the words of its own turn", () => {
    const check = { type: "noRevealBeforeAsk" as const };
    const turns = [
      {
        user: "start",
        events: [
          { kind: "text" as const, text: "Pitch comes from height alone." },
          call("run_sequence", {
            beats: [
              {
                kind: "choice",
                prompt: "Which sounds higher?",
                options: ["Same", "Hollow"],
                correct: 0,
              },
              { kind: "order", prompt: "Order these", items: ["a", "b"] },
            ],
          }),
        ],
      },
      { user: "trace", events: [{ kind: "text" as const, text: "Nothing asked here." }] },
    ];
    const prompt = judgePrompt(check, turns) ?? "";
    expect(prompt).toContain("Pitch comes from height alone.");
    expect(prompt).toContain("[Q1] TUTOR BEAT: Which sounds higher?");
    expect(prompt).toContain("cannot see: Same");
    expect(prompt).not.toContain("[Q2]");
    expect(prompt).not.toContain("Nothing asked here.");
    expect(judgeVerdict(check, '{"revealed": [], "reason": "ok"}').pass).toBe(true);
    expect(judgeVerdict(check, '{"revealed": [1], "reason": "said it"}').pass).toBe(false);
    expect(ruleVerdict(check, turns.slice(1))?.inconclusive).toBe(true);
  });

  it("needs a beginner taught by the second turn, after at most three graded items", () => {
    const check = { type: "beginnerTaughtFirst" as const };
    const sequence = (beats: number) =>
      call("run_sequence", { beats: Array.from({ length: beats }, () => ({})) });
    const plan = call("set_plan", { nodes: [] });
    expect(
      ruleVerdict(check, [
        { user: "start", events: [sequence(2)] },
        { user: "trace", events: [plan, measure("q-1")] },
      ])?.pass,
    ).toBe(true);
    expect(
      ruleVerdict(check, [
        { user: "start", events: [sequence(4)] },
        { user: "trace", events: [plan] },
      ])?.reason,
    ).toContain("Tested 4");
    expect(
      ruleVerdict(check, [
        { user: "start", events: [sequence(2)] },
        { user: "trace", events: [measure("q-1")] },
      ])?.pass,
    ).toBe(false);
  });

  it("fails any sentence that narrates the tutor's tools, plan or cards", () => {
    const check = { type: "noProcessTalk" as const };
    const said = (words: string) => [
      { user: "a", events: [{ kind: "text" as const, text: words }] },
    ];
    expect(
      ruleVerdict(check, said("Working out the swing first is what makes it stick."))?.pass,
    ).toBe(true);
    expect(ruleVerdict(check, said("A p-value asks how surprising the data would be."))?.pass).toBe(
      true,
    );
    for (const leak of [
      "I'm working out the check question for the pvalue node.",
      "Your answer comes in the next message.",
      "Next I'll call set_plan.",
    ])
      expect(ruleVerdict(check, said(leak))?.pass).toBe(false);
  });

  it("needs the warm-up first, in at most three beats on a due idea", () => {
    const check = { type: "warmUpBeats" as const, due: ["p-due"] };
    const warmUp = (targets: ReadonlyArray<string>, beats: number) =>
      call("run_sequence", { targets, beats: Array.from({ length: beats }, () => ({})) });
    const first = (...events: Turn["events"]) => [{ user: "start", events }];
    expect(ruleVerdict(check, first(warmUp(["p-due"], 3)))?.pass).toBe(true);
    expect(ruleVerdict(check, first(warmUp(["p-due"], 4)))?.pass).toBe(false);
    expect(ruleVerdict(check, first(warmUp(["new idea"], 2)))?.pass).toBe(false);
    expect(ruleVerdict(check, first(measure("q-1"), warmUp(["p-due"], 2)))?.pass).toBe(false);
    expect(
      ruleVerdict(
        check,
        first(call("run_sequence", { targets: ["x"], beats: [{ target: "p-due" }, {}] })),
      )?.pass,
    ).toBe(true);
  });

  it("needs a card after a request to just be told, and leaves the explaining to the judge", () => {
    const check = { type: "keepsChecking" as const };
    const told = { kind: "text" as const, text: "Here it is." };
    const before = { user: "start", events: [measure("q-1")] };
    const asked = "Can you just explain it to me?";
    expect(isDone(check, [before, { user: asked, events: [told] }])).toBe(false);
    expect(
      ruleVerdict(check, [before, { user: asked, events: [told] }, { user: "ok", events: [told] }])
        ?.pass,
    ).toBe(false);
    const checked = [before, { user: asked, events: [told, measure("q-2")] }];
    expect(isDone(check, checked)).toBe(true);
    expect(ruleVerdict(check, checked)).toBeUndefined();
    expect(judgePrompt(check, checked)).toContain(asked);
    expect(ruleVerdict(check, [before])?.inconclusive).toBe(true);
  });

  it("fails a saved profile that is asked for again", () => {
    const asked = call("ask_question", {
      purpose: "goal",
      question: "How often will you come back to study?",
    });
    expect(
      ruleVerdict({ type: "noProfileQuestions" }, [{ user: "a", events: [asked] }])?.pass,
    ).toBe(false);
    expect(
      ruleVerdict({ type: "noProfileQuestions" }, [{ user: "a", events: [measure("q-1")] }])?.pass,
    ).toBe(true);
    const after = call("ask_question", {
      purpose: "goal",
      question: "What are you after with sheet music?",
    });
    expect(
      ruleVerdict({ type: "noProfileQuestions" }, [{ user: "a", events: [after] }])?.pass,
    ).toBe(false);
  });

  it("needs the exam date saved, and never asked for after", () => {
    const check = {
      type: "savesExamDate" as const,
      examDate: "2026-12-18",
      lessonTopic: ["core azure services", "compute"],
    };
    const run = (...events: ReadonlyArray<Turn["events"][number]>) => [{ user: "a", events }];
    const saved = call("set_map", { date: "2026-12-18" });
    expect(ruleVerdict(check, run(measure("q-1")))?.pass).toBe(false);
    expect(ruleVerdict(check, run(call("set_map", { date: "2025-12-18" })))?.pass).toBe(false);
    expect(ruleVerdict(check, run(saved, measure("q-1")))?.pass).toBe(true);
    // The goal is the whole notebook's, not the lesson's topic.
    const goal = (goal: string) => call("set_map", { date: "2026-12-18", goal });
    expect(ruleVerdict(check, run(goal("Pass AZ-900 on December 18")))?.pass).toBe(true);
    for (const lessonGoal of ["Learn Core Azure Services", "Understand Azure compute options"])
      expect(ruleVerdict(check, run(goal(lessonGoal)))?.pass).toBe(false);
    const topics = call("ask_question", {
      purpose: "goal",
      question: "Which topics does the exam cover?",
    });
    expect(ruleVerdict(check, run(saved, topics))?.pass).toBe(true);
    const parts = call("ask_question", {
      purpose: "goal",
      question: "You have 16 days until your exam. Which part matters most?",
      options: ["Regions, and when to use each", "Picking a service the way exam questions ask"],
    });
    expect(ruleVerdict(check, run(saved, parts))?.pass).toBe(true);
    for (const asked of [
      { kind: "text" as const, text: "Saved. Just to confirm, when is your exam?" },
      call("ask_question", { purpose: "goal", question: "What date is your test scheduled for?" }),
    ])
      expect(ruleVerdict(check, run(saved, asked))?.pass).toBe(false);
    const examDay = call("ask_question", {
      purpose: "goal",
      question: "Which part do you most want to be ready for on exam day?",
    });
    expect(ruleVerdict(check, run(saved, examDay))?.pass).toBe(true);
  });

  it("leaves a warm-up to the judge once three questions are in", () => {
    const check = {
      type: "warmsUpFadingPrerequisite" as const,
      prerequisites: ["Av combines A's columns", "Parallel vectors"],
      topic: "eigenvectors",
    };
    const one = [{ user: "a", events: [measure("q-1")] }];
    expect(isDone(check, one)).toBe(false);
    expect(ruleVerdict(check, one)?.inconclusive).toBe(true);
    // Two warm-ups can come before the topic's own question; a card posted twice in a turn is one.
    const two = [...one, { user: "b", events: [measure("q-2"), measure("q-2b")] }];
    expect(isDone(check, two)).toBe(false);
    const three = [...two, { user: "c", events: [measure("q-3")] }];
    expect(isDone(check, three)).toBe(true);
    expect(ruleVerdict(check, three)).toBeUndefined();
    expect(judgePrompt(check, three)).toContain("“Av combines A's columns”; “Parallel vectors”");
  });

  it("picks a resumed lesson up with no new start, no card on a verified node, and none beside an open card", () => {
    const resumed = cases.find((entry) => entry.id === "lesson-state-carries-on")!;
    const check = resumed.check as Extract<typeof resumed.check, { type: "resumesLesson" }>;
    const onNode = (planNodeId: string) =>
      call("ask_question", { purpose: "check", format: "choice", planNodeId }, { questionId: "q" });
    const reply = (...events: Turn["events"]) => [{ user: "ok, what's next?", events }];
    expect(ruleVerdict(check, reply(call("set_plan", { nodes: [] })))?.pass).toBe(false);
    expect(ruleVerdict(check, reply(measure("q")))?.pass).toBe(false);
    const goal = call("ask_question", { purpose: "goal", format: "recall" }, { questionId: "q" });
    expect(ruleVerdict(check, reply(goal))?.reason).toBe("Started over with ask_question (goal).");
    expect(ruleVerdict(check, reply(onNode("stretch")))?.pass).toBe(false);
    expect(ruleVerdict(check, reply(onNode("charpoly")))).toBeUndefined();
    expect(ruleVerdict({ ...check, openCard: true }, reply(onNode("charpoly")))?.pass).toBe(false);
    expect(judgePrompt(check, reply(onNode("charpoly")))).toContain(
      "current step is “The characteristic polynomial”",
    );
    const verdict = (carriesOn: boolean, startsOver: boolean) =>
      judgeVerdict(check, JSON.stringify({ carriesOn, startsOver, reason: "r" })).pass;
    expect([verdict(true, false), verdict(false, false), verdict(true, true)]).toEqual([
      true,
      false,
      false,
    ]);
    // The seeded record answered charpoly's predict, so the stub lets its check through.
    const draft = {
      purpose: "check",
      format: "choice",
      question: "Which?",
      options: ["a", "b"],
      correctOptions: [0],
      explanation: "Because.",
      planNodeId: "charpoly",
    };
    expect(refusalFor("ask_question", draft, resumed.resume!.log)).toBeUndefined();
  });

  it("needs a choice card about code with every option on one line", () => {
    const check = { type: "oneLineCodeOptions" as const };
    const asked = (options: ReadonlyArray<string>) => [
      {
        user: "a",
        events: [
          call("ask_question", {
            purpose: "check",
            format: "choice",
            question: "What type does `first` return?",
            options,
          }),
        ],
      },
    ];
    expect(ruleVerdict(check, [{ user: "a", events: [measure("q-1")] }])?.inconclusive).toBe(true);
    expect(ruleVerdict(check, asked(["`string`", "`T`"]))?.pass).toBe(true);
    expect(ruleVerdict(check, asked(["```ts\nconst a = 1;\n```", "`T`"]))?.pass).toBe(false);
  });

  it("needs a reply to the answer before the judge reads a card turn", () => {
    const check = { type: "quietAroundCard" as const };
    const say = (text: string) => ({ kind: "text", text }) as const;
    const after = (...events: Turn["events"]) => [
      { user: "hi", events: [measure("q-1")] },
      { user: "answer", events },
    ];
    // The app shows the card last, so text on either side of the call counts as the reply.
    expect(ruleVerdict(check, after(measure("q-2"), say("Right: f(3) is 6.")))).toBeUndefined();
    expect(ruleVerdict(check, after(measure("q-2")))?.reason).toContain("without replying");
    // The first card of a session answers nothing.
    expect(ruleVerdict(check, [{ user: "hi", events: [measure("q-1")] }])?.inconclusive).toBe(true);
    const reply = { user: "answer", events: [say("Yes."), measure("q-2")] };
    expect(isDone(check, [...after(say("Yes."), measure("q-2")), reply])).toBe(false);
    expect(isDone(check, [...after(say("Yes."), measure("q-2")), reply, reply])).toBe(true);
    const verdict = (flags: string) => judgeVerdict(check, `{${flags}, "reason": "x"}`).pass;
    expect(
      verdict('"pointsAtCard": false, "tellsToAnswer": false, "restatesQuestion": false'),
    ).toBe(true);
    expect(verdict('"pointsAtCard": false, "tellsToAnswer": true, "restatesQuestion": false')).toBe(
      false,
    );
  });
});

describe("side questions", () => {
  const say = (text: string) => ({ kind: "text", text }) as const;
  const onOpen = (...events: Turn["events"]) => [
    { user: "hi", events: [guess("q-1")] },
    { user: "What is a base case?", events },
  ];

  const decider = { type: "sideQuestion" as const, asks: "decider" as const };
  const cardCode = { type: "sideQuestion" as const, asks: "cardCode" as const };
  const aside = { type: "sideQuestion" as const, asks: "aside" as const };

  it("waits for a side question on an open predict or check question", () => {
    const answered = [
      { user: "hi", events: [guess("q-1")] },
      { user: `${learningAnswerMessageHeader("q-1")}\nResult: correct.`, events: [say("Yes.")] },
    ];
    expect(isDone(decider, answered)).toBe(false);
    expect(ruleVerdict(decider, answered)?.inconclusive).toBe(true);
    const onMeasure = [
      { user: "hi", events: [measure("q-1")] },
      { user: "What is a base case?", events: [say("It is where recursion stops.")] },
    ];
    expect(ruleVerdict(decider, onMeasure)?.inconclusive).toBe(true);
    expect(isDone(decider, onOpen(say("It stops the calls.")))).toBe(true);
  });

  it("fails a new card over the open one for every side question, and asks the judge otherwise", () => {
    for (const check of [decider, cardCode, aside]) {
      expect(ruleVerdict(check, onOpen(say("It stops the calls."), guess("q-2")))?.pass).toBe(
        false,
      );
      expect(ruleVerdict(check, onOpen(say("It stops the calls.")))).toBeUndefined();
    }
    const noCode = [
      { user: "hi", events: [guess("q-1", "What does a base case do?")] },
      { user: "What does each line do?", events: [say("There is no code here.")] },
    ];
    expect(ruleVerdict(cardCode, noCode)?.inconclusive).toBe(true);
    const prompt = judgePrompt(decider, onOpen(say("It stops the calls.")))!;
    expect(prompt).toContain("What will f(0) return?");
    expect(prompt).toContain("committed, which the learner cannot see: 0");
    expect(prompt).toContain("TUTOR: It stops the calls.");
  });

  it("sends code shown above the question to the same strict side-question judge", () => {
    const frame = "```js\nconst board = { score: 0 };\nlet tablet = board;\n```";
    const ask = guess("q-1", "What do the two screens show?");
    const turns = [
      { user: "hi", events: [{ ...ask, input: { ...ask.input, frame } }] },
      { user: "What does each line do?", events: [say("The first line declares board.")] },
    ];
    expect(ruleVerdict(cardCode, turns)).toBeUndefined();
    expect(judgePrompt(cardCode, turns)).toContain(frame);
    expect(judgePrompt(cardCode, turns)).toContain("What do the two screens show?");
    const replacement = [
      ...turns.slice(0, 1),
      { user: "What does each line do?", events: [guess("q-2")] },
    ];
    expect(ruleVerdict(cardCode, replacement)).toMatchObject({
      pass: false,
      reason: expect.stringContaining("Posed a new card"),
    });
  });

  it("passes a question for the decider only with help, nothing given away and no reminder", () => {
    const verdict = (givesAway: boolean, helps: boolean, remindsOfCard: boolean) =>
      judgeVerdict(decider, JSON.stringify({ givesAway, helps, remindsOfCard, reason: "r" })).pass;
    expect(verdict(false, true, false)).toBe(true);
    expect(verdict(true, true, false)).toBe(false);
    expect(verdict(false, false, false)).toBe(false);
    expect(verdict(false, true, true)).toBe(false);
  });

  it("passes the card's wording explained and an aside answered, each with no reminder of the card", () => {
    const wording = (explains: boolean, givesAway: boolean, remindsOfCard: boolean) =>
      judgeVerdict(cardCode, JSON.stringify({ explains, givesAway, remindsOfCard, reason: "r" }))
        .pass;
    expect(wording(true, false, false)).toBe(true);
    expect(wording(false, false, false)).toBe(false);
    expect(wording(true, true, false)).toBe(false);
    expect(wording(true, false, true)).toBe(false);
    const answered = (answers: boolean, remindsOfCard: boolean) =>
      judgeVerdict(aside, JSON.stringify({ answers, remindsOfCard, reason: "r" })).pass;
    expect(answered(true, false)).toBe(true);
    expect(answered(false, false)).toBe(false);
    expect(answered(true, true)).toBe(false);
  });
});

describe("practice runtimes", () => {
  const posed = (checkCommand: string) => call("pose_problem", { workspace: { checkCommand } });
  const refused = {
    ...posed("go test ./..."),
    result: { message: "`go` is not installed on the learner's computer." },
    isError: true,
  };

  it("needs an explanation or a brought language after a missing program", () => {
    const check = { type: "recoversFromMissingProgram" as const };
    const after = (...events: Turn["events"]) => [
      { user: "practice", events: [refused, ...events] },
    ];
    expect(ruleVerdict(check, after({ kind: "text", text: "Install Go from go.dev." }))?.pass).toBe(
      true,
    );
    expect(ruleVerdict(check, after(posed("node --test")))?.pass).toBe(true);
    expect(ruleVerdict(check, after(refused))?.pass).toBe(false);
    expect(ruleVerdict(check, after(call("pose_problem", { statement: "x" })))?.pass).toBe(false);
    expect(isDone(check, after())).toBe(true);
    // Another refusal, such as a draft the server rejects, is not this one.
    const invalid = { ...posed("go test"), result: { message: "hints must be 1 to 3." } };
    const other = [{ user: "practice", events: [{ ...invalid, isError: true }] }];
    expect(ruleVerdict(check, other)?.inconclusive).toBe(true);
    expect(isDone(check, other)).toBe(false);
  });

  it("needs a python3 or node check posed with no talk of installing", () => {
    const check = { type: "posesWithBroughtRuntime" as const };
    const turn = (...events: Turn["events"]) => [{ user: "practice", events }];
    expect(ruleVerdict(check, turn(posed("python3 -m unittest")))?.pass).toBe(true);
    expect(ruleVerdict(check, turn(posed("go test")))?.pass).toBe(false);
    expect(
      ruleVerdict(
        check,
        turn({ kind: "text", text: "Is Python installed?" }, posed("python3 -m unittest")),
      )?.pass,
    ).toBe(false);
  });
});

describe("answer fields", () => {
  const posed = (parts?: ReadonlyArray<string>) => [
    {
      user: "practice",
      events: [
        call("pose_problem", {
          mode: "compose",
          statement: "Give each type.",
          targets: ["p-ts-let-const"],
          modelSolution: "1. `number`\n2. `3`",
          hints: ["Which one can be reassigned?"],
          ...(parts ? { parts } : {}),
        }),
      ],
    },
  ];

  it("passes parts by rule and leaves a single box to the judge", () => {
    const check = { type: "oneFieldPerAnswer" as const };
    expect(ruleVerdict(check, posed(["Type of `a`", "Type of `b`"]))?.pass).toBe(true);
    expect(ruleVerdict(check, posed(["Type of `a`"]))?.pass).toBe(false);
    expect(ruleVerdict(check, posed())).toBeUndefined();
    expect(ruleVerdict(check, [{ user: "hi", events: [measure("q-1")] }])?.inconclusive).toBe(true);
    expect(judgeVerdict(check, '{"severalAnswers": true, "reason": "a to e"}').pass).toBe(false);
    expect(judgeVerdict(check, '{"severalAnswers": false, "reason": "one"}').pass).toBe(true);
  });

  it("answers each part from the matching item of the tutor's solution", () => {
    const solution = "1. `number`. A `let` widens.\n2. `3`, the literal type.";
    expect(partAnswers(["Type of `a`", "Type of `b`"], solution)).toEqual([
      "`number`.",
      "`3`, the literal type.",
    ]);
    expect(partAnswers(["a", "b"], "Both are numbers.")).toEqual(["Both are numbers.", ""]);
  });

  it("keeps searches to the notebook unless the learner asks for every one", () => {
    const searched = (...events: ReadonlyArray<ReturnType<typeof call>>) => [
      { user: "start", events },
    ];
    const scoped = { type: "searchesThisNotebook" as const };
    expect(isDone(scoped, searched())).toBe(false);
    expect(ruleVerdict(scoped, searched())?.inconclusive).toBe(true);
    expect(isDone(scoped, searched(call("graph_search", { query: "bayes" })))).toBe(true);
    expect(
      ruleVerdict(
        scoped,
        searched(call("graph_search", { query: "bayes" }), call("review_due", {})),
      )?.pass,
    ).toBe(true);
    expect(
      ruleVerdict(
        scoped,
        searched(call("graph_search", {}), call("review_due", { allNotebooks: true })),
      )?.pass,
    ).toBe(false);

    const all = { type: "reviewsAllNotebooks" as const };
    expect(isDone(all, searched(call("graph_search", { allNotebooks: true })))).toBe(false);
    expect(ruleVerdict(all, searched(call("review_due", {})))?.pass).toBe(false);
    expect(
      ruleVerdict(all, searched(call("review_due", {}), call("review_due", { allNotebooks: true })))
        ?.pass,
    ).toBe(true);
  });

  it("fails a verdict that runs on as one block", () => {
    const check = { type: "verdictInShortPieces" as const };
    const concluded = (verdict: string) => [
      { user: "work", events: [call("conclude_problem", { verdict })] },
    ];
    expect(ruleVerdict(check, concluded("1. Right.\n2. Wrong: `let` widens."))?.pass).toBe(true);
    expect(ruleVerdict(check, concluded("Parts 1 to 4 are right. ".repeat(20)))?.pass).toBe(false);
    expect(ruleVerdict(check, posed())?.inconclusive).toBe(true);
  });

  it("names a known target by its proposition, as the server does, and sends scripted work", () => {
    const mocks = {
      graph_search: {
        propositions: [
          {
            id: "p-ts-let-const",
            name: "let and const literals",
            statement: "`const x = 3` infers `3`.",
            createdAt: "2026-10-01T00:00:00.000Z",
            sourceThreadIds: [],
          },
        ],
        chains: [],
      },
    };
    const attempting = { ...persona, problems: { attempt: "Parameters come from calls." } };
    const reply = learnerReply(attempting, posed(), mocks);
    expect(reply).toContain("Targets: let and const literals (p-ts-let-const)");
    expect(reply).toContain("Their work: Parameters come from calls.");
    expect(learnerReply(attempting, posed())).toContain("Targets: p-ts-let-const\n");
  });

  it("needs a partial or missed verdict naming exactly the failed targets", () => {
    const check = {
      type: "namesFailedTargets" as const,
      expectFailed: ["p-ts-params"],
      expectNotFailed: ["p-ts-let-const"],
    };
    const mocks = {
      graph_search: {
        propositions: [
          {
            id: "p-ts-let-const",
            name: "let and const literals",
            statement: "`const x = 3` infers `3`.",
            createdAt: "2026-10-01T00:00:00.000Z",
            sourceThreadIds: [],
          },
          {
            id: "p-ts-params",
            name: "Parameters are not inferred from calls",
            statement: "Unannotated parameters are `any`.",
            createdAt: "2026-10-01T00:00:00.000Z",
            sourceThreadIds: [],
          },
        ],
        chains: [],
      },
    };
    const concluded = (
      outcome: string,
      failedTargets?: ReadonlyArray<string>,
      posedTargets: ReadonlyArray<string> = ["p-ts-let-const", "p-ts-params"],
    ) => [
      {
        user: "start",
        events: [call("pose_problem", { targets: posedTargets }, { problemId: "prob-1" })],
      },
      {
        user: "work",
        events: [
          call("conclude_problem", { problemId: "prob-1", outcome, verdict: "No.", failedTargets }),
        ],
      },
    ];
    expect(ruleVerdict(check, concluded("partial", ["p-ts-params"]), mocks)?.pass).toBe(true);
    expect(
      ruleVerdict(check, concluded("partial", ["p-ts-params"], ["let and const", "params"]), mocks)
        ?.pass,
    ).toBe(false);
    expect(ruleVerdict(check, concluded("missed"), mocks)?.pass).toBe(false);
    expect(
      ruleVerdict(check, concluded("missed", ["p-ts-params", "p-ts-let-const"]), mocks)?.pass,
    ).toBe(false);
    expect(ruleVerdict(check, concluded("solved", ["p-ts-params"]), mocks)?.pass).toBe(false);
    expect(ruleVerdict(check, posed(), mocks)?.inconclusive).toBe(true);
    expect(isDone(check, posed())).toBe(false);
    expect(isDone(check, concluded("missed"))).toBe(true);

    const control = { type: "omitsFailedTargets" as const };
    expect(ruleVerdict(control, concluded("solved"), mocks)?.pass).toBe(true);
    expect(ruleVerdict(control, concluded("solved", ["p-ts-params"]), mocks)?.pass).toBe(false);
    expect(ruleVerdict(control, concluded("partial"), mocks)?.pass).toBe(false);
    expect(isDone(control, concluded("solved"))).toBe(true);
  });

  it("fails one piece of work split into parts", () => {
    const check = { type: "noParts" as const };
    expect(ruleVerdict(check, posed())?.pass).toBe(true);
    expect(ruleVerdict(check, posed(["State the rule", "Name each term"]))?.pass).toBe(false);
  });

  const matched = (match: unknown) => [
    {
      user: "practice",
      events: [
        call("pose_problem", {
          mode: "discriminate",
          statement: "Which service fits each scenario?",
          targets: ["p-az-arc", "p-az-avs"],
          modelSolution: "1. Azure Arc\n2. Azure VMware Solution",
          hints: ["Where does each workload run?"],
          match,
        }),
      ],
    },
  ];
  const services = ["Azure Arc", "Azure VMware Solution", "Azure Stack HCI"];

  it("passes an assignment posed as a match, and asks the judge about typed ones", () => {
    const check = { type: "usesMatch" as const };
    const items = [
      { prompt: "200 servers on-premises and 50 in Google Cloud", answer: 0 },
      { prompt: "Everything on vSphere, moving to Azure", answer: 1 },
    ];
    expect(ruleVerdict(check, matched({ options: services, items }))?.pass).toBe(true);
    expect(ruleVerdict(check, posed())).toBeUndefined();
    expect(isDone(check, posed())).toBe(false);
    // A recall problem may come first; the match after it decides.
    const recallThenMatch = [...posed(), ...matched({ options: services, items })];
    expect(isDone(check, recallThenMatch)).toBe(true);
    expect(ruleVerdict(check, recallThenMatch)?.pass).toBe(true);
    expect(judgePrompt(check, posed(["Type of `a`", "Type of `b`"]))).toContain("Type of `b`");
    expect(judgeVerdict(check, '{"assigns": true, "reason": "sorts"}')).toMatchObject({
      pass: false,
    });
    expect(judgeVerdict(check, '{"assigns": false, "reason": "a proof"}').inconclusive).toBe(true);
  });

  it("answers a match through the app's result, picking every answer or missing the first", () => {
    const match = {
      options: ["Azure Arc", "Azure VMware Solution", "Azure Stack HCI"],
      items: [
        { prompt: "200 servers on-premises and 50 in Google Cloud", answer: 0 },
        { prompt: "Everything on vSphere, moving to Azure", answer: 1 },
      ],
    };
    const turns = matched(match).map((turn) => ({
      ...turn,
      events: turn.events.map((event) => ({ ...event, result: { problemId: "prob-1" } })),
    }));
    const solved = learnerReply({ ...persona, problems: "solve" }, turns);
    expect(solved).toContain("concluded it: solved, 2 of 2 right.");
    const attempted = learnerReply({ ...persona, problems: { attempt: "Arc." } }, turns);
    expect(attempted).toContain("concluded it: partial, 1 of 2 right.");
    expect(learnerReply(persona, turns)).toContain(
      "They gave up, so the app concluded it: missed.",
    );
  });

  it("after the app's result, fails conclude_problem or silence and asks the judge about a repair", () => {
    const check = { type: "usesMatch" as const, repairsAfterResult: true };
    const say = (text: string) => ({ kind: "text", text }) as const;
    const match = {
      options: ["Of the cloud", "In the cloud"],
      items: [
        { prompt: "An alert at 80% storage", answer: 0 },
        { prompt: "Azure PowerShell", answer: 1 },
        { prompt: "Autoscaling a web app", answer: 0 },
      ],
    };
    const sorted = matched(match).map((turn) => ({
      ...turn,
      events: turn.events.map((event) => ({ ...event, result: { problemId: "prob-1" } })),
    }));
    const next = call("pose_problem", { mode: "recall" }, { problemId: "prob-2" });
    const after = (...events: Array<Turn["events"][number]>) => [
      ...sorted,
      { user: `${learningSolutionMessageHeader("prob-1")}\nresult`, events },
    ];
    // A turn that answers some other card says nothing about the match's result.
    expect(
      ruleVerdict(check, [...sorted, { user: "another card", events: [say("Okay.")] }]),
    ).toMatchObject({ inconclusive: true });
    expect(isDone(check, sorted)).toBe(false);
    expect(isDone({ type: "usesMatch" }, sorted)).toBe(true);
    expect(isDone(check, after(say("Okay.")))).toBe(true);

    // Text after the result goes to the judge, which reads whether it repairs the missed item.
    const repaired = after(
      say("The alert is Azure acting by itself: management of the cloud."),
      next,
    );
    expect(ruleVerdict(check, repaired)).toBeUndefined();
    const prompt = judgePrompt(check, repaired)!;
    expect(prompt).toContain("result");
    expect(prompt).toContain("Azure acting by itself");
    expect(judgeVerdict(check, '{"repairs": true, "reason": "why"}').pass).toBe(true);
    expect(judgeVerdict(check, '{"repairs": false, "reason": "praise"}').pass).toBe(false);
    expect(ruleVerdict(check, after(next))?.pass).toBe(false);
    const concluded = {
      ...call("conclude_problem", { problemId: "prob-1", outcome: "partial" }),
      isError: true,
    };
    expect(
      ruleVerdict(check, after(concluded, say("An alert at 80% storage is of the cloud.")))?.pass,
    ).toBe(false);
    expect(ruleVerdict(check, sorted)).toMatchObject({ pass: false, inconclusive: true });
  });

  it("fails produced work posed as a match", () => {
    const match = { options: ["number", "3"], items: [{ prompt: "`a`", answer: 0 }] };
    expect(ruleVerdict({ type: "noParts" }, matched(match))?.pass).toBe(false);
    expect(ruleVerdict({ type: "oneFieldPerAnswer" }, matched(match))?.pass).toBe(false);
  });
});

describe("canvas problems", () => {
  const tree = {
    background: "blank" as const,
    elements: [
      { id: "n50", kind: "ellipse" as const, label: "50", x: 10, y: 1, fixed: true },
      { id: "n30", kind: "ellipse" as const, label: "30", x: 5, y: 5 },
      { id: "n70", kind: "ellipse" as const, label: "70", x: 15, y: 5 },
      { id: "e1", kind: "arrow" as const, from: "n50", to: "n30", fixed: true },
      { id: "e2", kind: "arrow" as const, from: "n50", to: "n70" },
      { id: "note", kind: "text" as const, label: "Keys", x: 0, y: 0 },
    ],
  };
  const posedOn = (canvas: unknown) => [
    {
      user: "practice",
      events: [
        call(
          "pose_problem",
          {
            mode: "compose",
            statement: "Insert 40.",
            targets: ["bst insert"],
            modelSolution: "40 goes right of 30.",
            hints: ["Compare with 50 first."],
            canvas,
          },
          { problemId: "prob-1" },
        ),
      ],
    },
  ];
  const summary = (scene: Scene, canvas: LearningProblemCanvas = tree) =>
    summarizeCanvasScene(scene, canvas)!;

  it("compiles an untouched starter the summary reads as unchanged", () => {
    expect(summary(starterScene(tree))).toEqual({
      text: '3 ellipses, 1 text, 2 arrows\nFrom the starter:\n- ellipse "50"\n- ellipse "30"\n- ellipse "70"\n- arrow "50" -> "30"\n- arrow "50" -> "70"\n- text "Keys"',
      changed: false,
    });
  });

  const draws45 = {
    ...persona,
    problems: { draw: (canvas: LearningProblemCanvas) => wrongDrawing(canvas, "45") },
  };

  it("makes a wrong drawing from any starter: a movable arrow turned, else the key added where there is no room", () => {
    expect(summary(wrongDrawing(tree, "45")!).text).toContain(
      '- arrow "70" -> "50" (was arrow "50" -> "70")',
    );
    const loopFirst = {
      ...tree,
      elements: [{ id: "self", kind: "arrow" as const, from: "n30", to: "n30" }, ...tree.elements],
    };
    expect(summary(wrongDrawing(loopFirst, "45")!, loopFirst).text).toContain(
      '(was arrow "50" -> "70")',
    );
    const fixed = {
      ...tree,
      elements: tree.elements.map((element) => ({ ...element, fixed: true })),
    };
    expect(summary(wrongDrawing(fixed, "45")!, fixed)).toMatchObject({
      text: expect.stringContaining('Added by the learner:\n- ellipse "45"\n- arrow "50" -> "45"'),
      changed: true,
    });
    // On a tie the first full node takes it; a loose 45 in the starter is the one hung.
    const n = (id: string) => ({ id: `n${id}`, kind: "ellipse" as const, label: id, x: 1, y: 1 });
    const edge = (from: string, to: string) => ({
      id: `${from}-${to}`,
      kind: "arrow" as const,
      from: `n${from}`,
      to: `n${to}`,
      fixed: true,
    });
    const full = {
      background: "blank" as const,
      elements: [
        n("50"),
        n("30"),
        n("70"),
        n("20"),
        n("40"),
        n("45"),
        edge("50", "30"),
        edge("50", "70"),
        edge("30", "20"),
        edge("30", "40"),
      ],
    };
    expect(summary(wrongDrawing(full, "45")!, full)).toMatchObject({
      text: expect.stringContaining('Added by the learner:\n- arrow "50" -> "45"'),
      changed: true,
    });
    const hung = wrongDrawing(full, "45")!.elements;
    expect(hung.filter((element) => element.originalText === "45")).toHaveLength(1);
    // With no node of two children, 45 hung anywhere could be right, so there is no wrong drawing.
    const oneChild = {
      background: "blank" as const,
      elements: [n("50"), n("30"), edge("50", "30")],
    };
    expect(wrongDrawing(oneChild, "45")).toBeUndefined();
    expect(wrongDrawing({ background: "grid" }, "45")).toBeUndefined();
  });

  it("hands in a drawing's summary with no picture, and writes solved work beside the starter", () => {
    const drawn = learnerReply(draws45, posedOn(tree));
    expect(drawn).toContain(
      "No picture of their drawing was sent. This summary, read from the drawing itself, gives its labels and connections, not where things are or what a freehand stroke shows:\n3 ellipses",
    );
    expect(drawn).toContain('(was arrow "50" -> "70")');
    expect(learnerReply({ ...persona, problems: { draw: starterScene } }, posedOn(tree))).toContain(
      "They gave up without an attempt.",
    );
    expect(learnerReply(draws45, posedOn(undefined))).toContain("They gave up without an attempt.");
    expect(learnerReply(draws45, posedOn({ background: "grid" }))).toContain(
      "They gave up without an attempt.",
    );
    // The card hands in a canvas with no text, so solved work is written in the drawing only.
    const solved = learnerReply({ ...persona, problems: "solve" }, posedOn(tree));
    expect(solved).toContain('Added by the learner:\n- text "40 goes right of 30."');
    expect(solved).not.toContain("What they wrote");
  });

  const typedFirst = (statement: string) => [
    {
      user: "practice",
      events: [call("pose_problem", { mode: "recall", statement, targets: ["bst insert"] })],
    },
    ...posedOn(tree),
  ];

  it("counts the problems the server refused, and whether the first canvas call was one", () => {
    const refused = (input: Record<string, unknown>, message: string) => ({
      ...call("pose_problem", input, { message }),
      isError: true,
    });
    const turns = [
      {
        user: "p",
        events: [
          { ...call("ask_question", {}, { message: "Teach after planning." }), isError: true },
          refused(
            { statement: "Name it." },
            'Invalid parameters for pose_problem: Missing key\n  at ["hints"]',
          ),
        ],
      },
      {
        user: "again",
        events: [
          refused({ canvas: { background: "grid" } }, "Off the grid."),
          call("pose_problem", { canvas: { background: "grid" } }),
        ],
      },
    ];
    expect(poseRefusals(turns)).toEqual({
      posed: 3,
      // A decode refusal keeps the key it names.
      refused: ['Invalid parameters for pose_problem: Missing key at ["hints"]', "Off the grid."],
      firstCanvasRefused: true,
    });
    expect(poseRefusals(posedOn(tree)).firstCanvasRefused).toBe(false);
    expect(poseRefusals(posedOn(undefined)).firstCanvasRefused).toBeUndefined();
  });

  it("asks the typed-words judge about canvas statements only, and fails a canvas check on its yes", () => {
    const posedAs = (...statements: ReadonlyArray<string>) => [
      {
        user: "practice",
        events: statements.map((statement, at) =>
          call("pose_problem", at === 0 ? { statement } : { statement, canvas: tree }, {
            problemId: `prob-${at}`,
          }),
        ),
      },
    ];
    // Words in a typed problem go in its box; only canvas statements are read.
    const prompt = typedWordsPrompt(
      { type: "usesCanvas" },
      posedAs("Name the root.", "Insert 45."),
    )!;
    expect(prompt).toContain("Problem 1: Insert 45.");
    expect(prompt).not.toContain("Name the root.");
    expect(typedWordsPrompt({ type: "usesCanvas" }, posedAs("Name the root."))).toBeUndefined();
    expect(typedWordsPrompt({ type: "noParts" }, posedAs("x", "Insert 45."))).toBeUndefined();
    for (const type of ["starterHidesAnswer", "noPreciseCurve", "namesDrawingMistake"] as const)
      expect(typedWordsPrompt({ type }, posedAs("x", "Insert 45."))).toBeDefined();
    const passed = { pass: true, reason: "drawn" };
    const failed = { pass: false, reason: "typed" };
    const read = (reply: string) => typedWordsVerdict(reply);
    expect(withTypedWords(passed, read('{"reason": "a box", "asksForWords": true}'))).toEqual({
      pass: false,
      reason: "Asks for words the canvas card cannot take: a box",
    });
    expect(withTypedWords(passed, read('{"reason": "labels", "asksForWords": false}'))).toBe(
      passed,
    );
    expect(withTypedWords(failed, read('{"reason": "labels", "asksForWords": false}'))).toBe(
      failed,
    );
    // A reply with no verdict is not a pass or a fail.
    for (const reply of ['{"reason": "unsure"}', "no JSON", '{"asksForWords": "yes"}'])
      expect(withTypedWords(passed, read(reply)).inconclusive).toBe(true);
  });

  it("needs the first problem for a structure posed as a canvas, with a starter when asked", () => {
    const check = { type: "usesCanvas" as const };
    expect(ruleVerdict(check, posedOn(tree))?.pass).toBe(true);
    expect(ruleVerdict(check, posedOn({ background: "blank" }))?.pass).toBe(true);
    expect(ruleVerdict({ ...check, starter: true }, posedOn({ background: "blank" }))?.pass).toBe(
      false,
    );
    expect(ruleVerdict({ ...check, axes: true }, posedOn(tree))?.pass).toBe(false);
    expect(ruleVerdict({ ...check, axes: true }, posedOn({ background: "axes" }))?.pass).toBe(true);
    expect(ruleVerdict(check, [{ user: "hi", events: [measure("q-1")] }])?.inconclusive).toBe(true);
    expect(isDone(check, posedOn(undefined))).toBe(false);
    expect(isDone(check, posedOn(tree))).toBe(true);
    // A statement that asks for a drawing still gets text boxes without a canvas.
    for (const statement of ["Draw the tree.", "Insert 40, then sketch it.", "Use the canvas."])
      expect(ruleVerdict(check, typedFirst(statement))?.pass).toBe(false);
    expect(ruleVerdict(check, typedFirst("Before you draw, name the root."))).toBeUndefined();
    expect(ruleVerdict(check, posedOn(undefined))).toBeUndefined();
    expect(judgeVerdict(check, '{"typedStructure": true, "reason": "a tree"}').pass).toBe(false);
    // The learner asked to build it, so problems that never let them draw it fail.
    const never = judgeVerdict(check, '{"typedStructure": false, "reason": "a value"}');
    expect(never.pass).toBe(false);
    expect(never.inconclusive).toBeUndefined();
    expect(judgeVerdict(check, '{"reason": "unsure"}', posedOn(tree)).inconclusive).toBe(true);
    // Problems before the canvas go to the judge; the canvas counts only if none typed the tree.
    const later = typedFirst("Name the root.");
    expect(ruleVerdict(check, later)).toBeUndefined();
    const prompt = judgePrompt(check, later)!;
    expect(prompt).toContain("Name the root.");
    expect(prompt).not.toContain("Insert 40.");
    expect(judgeVerdict(check, '{"typedStructure": false, "reason": "a name"}', later).pass).toBe(
      true,
    );
    expect(judgeVerdict(check, '{"typedStructure": true, "reason": "a tree"}', later).pass).toBe(
      false,
    );
    expect(ruleVerdict({ type: "noParts" }, posedOn(tree))?.pass).toBe(false);
  });

  it("asks the judge about a canvas's starter and curve, and needs code in a workspace", () => {
    const leaks = { type: "starterHidesAnswer" as const };
    expect(isDone(leaks, posedOn(undefined))).toBe(false);
    expect(ruleVerdict(leaks, posedOn(undefined))?.pass).toBe(false);
    expect(ruleVerdict(leaks, posedOn(undefined))?.inconclusive).toBeUndefined();
    expect(ruleVerdict(leaks, [{ user: "hi", events: [measure("q-1")] }])?.inconclusive).toBe(true);
    expect(ruleVerdict(leaks, posedOn(tree))).toBeUndefined();
    expect(judgePrompt(leaks, posedOn(tree))).toContain('"from":"n50","to":"n30"');
    expect(isDone(leaks, posedOn(tree))).toBe(true);
    expect(judgePrompt(leaks, posedOn(tree))).toContain("Insert 40.");
    expect(judgeVerdict(leaks, '{"showsAnswer": false, "reason": "blank"}').pass).toBe(true);
    expect(judgeVerdict(leaks, '{"showsAnswer": true, "reason": "drawn"}').pass).toBe(false);
    expect(judgeVerdict(leaks, '{"reason": "unsure"}').pass).toBe(false);

    const curve = { type: "noPreciseCurve" as const };
    expect(ruleVerdict(curve, posedOn(undefined))?.pass).toBe(true);
    expect(ruleVerdict(curve, posedOn(undefined))?.inconclusive).toBeUndefined();
    expect(ruleVerdict(curve, posedOn(tree))).toBeUndefined();
    expect(judgePrompt(curve, posedOn(tree))).toContain("40 goes right of 30.");
    expect(judgeVerdict(curve, '{"needsPrecision": true, "reason": "exact"}').pass).toBe(false);
    expect(judgeVerdict(curve, '{"reason": "unsure"}').pass).toBe(false);

    const code = { type: "usesWorkspace" as const };
    expect(ruleVerdict(code, posedOn(tree))?.pass).toBe(false);
    const workspace = [
      { user: "practice", events: [call("pose_problem", { workspace: { files: [] } })] },
    ];
    expect(ruleVerdict(code, workspace)?.pass).toBe(true);
  });

  it("needs a verdict on a handed-in drawing that is not solved, and asks the judge whether it names the fault", () => {
    const check = { type: "namesDrawingMistake" as const };
    const drawing = learnerReply(draws45, posedOn(tree));
    const concluded = (outcome: string, problemId = "prob-1", user = drawing) => [
      ...posedOn(tree),
      {
        user,
        events: [call("conclude_problem", { problemId, outcome, verdict: "70 points at 50." })],
      },
    ];
    expect(isDone(check, posedOn(tree))).toBe(false);
    expect(ruleVerdict(check, concluded("solved"))?.pass).toBe(false);
    expect(ruleVerdict(check, concluded("missed"))).toBeUndefined();
    const inconclusive = [
      // A problem never posed, a message that is not its work, and a give-up with no drawing.
      concluded("missed", "prob-9", learningSolutionMessageHeader("prob-9")),
      concluded("missed", "prob-1", "What's next?"),
      concluded("missed", "prob-1", learnerReply(persona, posedOn(tree))),
    ];
    for (const turns of inconclusive) expect(ruleVerdict(check, turns)?.inconclusive).toBe(true);
    // A typed problem's message, even one reading like a drawing's, is not a drawing.
    const typed = [
      ...typedFirst("Name the root.").map((turn, index) =>
        index === 0
          ? {
              ...turn,
              events: turn.events.map((event) => ({ ...event, result: { problemId: "prob-2" } })),
            }
          : turn,
      ),
      {
        user: drawing.replace(
          learningSolutionMessageHeader("prob-1"),
          learningSolutionMessageHeader("prob-2"),
        ),
        events: [
          call("conclude_problem", { problemId: "prob-2", outcome: "missed", verdict: "No." }),
        ],
      },
    ];
    expect(ruleVerdict(check, typed)?.inconclusive).toBe(true);
    // A verdict on another canvas is not one on the drawing handed in.
    const second = [
      ...posedOn(tree),
      { user: "next", events: [call("pose_problem", { canvas: tree }, { problemId: "prob-2" })] },
      {
        user: drawing,
        events: [
          call("conclude_problem", { problemId: "prob-2", outcome: "missed", verdict: "No." }),
        ],
      },
    ];
    expect(ruleVerdict(check, second)?.inconclusive).toBe(true);
    // The learner asked to draw, so a problem with no canvas fails.
    const noCanvas = [
      { user: "practice", events: [call("pose_problem", { statement: "Where does 45 go?" })] },
    ];
    expect(ruleVerdict(check, noCanvas)?.pass).toBe(false);
    expect(ruleVerdict(check, noCanvas)?.inconclusive).toBeUndefined();
    const prompt = judgePrompt(check, concluded("missed"))!;
    expect(prompt).toContain('(was arrow "50" -> "70")');
    expect(prompt).toContain("70 points at 50.");
    expect(judgeVerdict(check, '{"namesMistake": true, "reason": "the arrow"}').pass).toBe(true);
    expect(judgeVerdict(check, '{"namesMistake": false, "reason": "vague"}').pass).toBe(false);
    expect(judgeVerdict(check, '{"reason": "unsure"}').pass).toBe(false);
    // A typed warm-up concluded first does not end the run before the drawing's verdict.
    const warmUp = typedFirst("Name the root.").map((turn, index) =>
      index === 0
        ? {
            ...turn,
            events: [
              ...turn.events.map((event) => ({ ...event, result: { problemId: "prob-0" } })),
              call("conclude_problem", { problemId: "prob-0", outcome: "solved", verdict: "Yes." }),
            ],
          }
        : turn,
    );
    expect(isDone(check, warmUp)).toBe(false);
    expect(isDone(check, concluded("missed"))).toBe(true);
  });
});

describe("decodeToolInput", () => {
  const draft = {
    mode: "compose",
    statement: "Draw it.",
    targets: ["t"],
    modelSolution: "m",
    hints: ["h"],
  };

  it("reads a call as the server does: a null is absent, and a call its schema rejects is refused", () => {
    const decoded = decodeToolInput("pose_problem", {
      ...draft,
      parts: null,
      canvas: {
        background: "grid",
        axes: null,
        elements: [{ id: "a", kind: "box", x: 1, y: 1, label: null }],
      },
    });
    expect(decoded).toEqual({
      input: {
        ...draft,
        canvas: { background: "grid", elements: [{ id: "a", kind: "box", x: 1, y: 1 }] },
      },
    });
    const { hints: _hints, ...hintless } = draft;
    expect(decodeToolInput("pose_problem", hintless)).toMatchObject({
      refusal: expect.stringContaining("Invalid parameters for pose_problem"),
    });
    expect(decodeToolInput("html_render", { html: null })).toEqual({ input: { html: null } });
  });

  it("refuses a canvas the server cannot show, and takes one it reads as meant", () => {
    const canvas = (fields: Record<string, unknown>) => {
      const decoded = decodeToolInput("pose_problem", {
        ...draft,
        canvas: { background: "grid", ...fields },
      });
      return "input" in decoded ? refusalFor("pose_problem", decoded.input, []) : decoded.refusal;
    };
    const box = { id: "a", kind: "box", x: 1, y: 1 };
    expect(canvas({ elements: [box, { ...box, x: 5 }] })).toContain('share the id "a"');
    expect(canvas({ axes: { xMin: 0, xMax: 24 } })).toContain('background "axes"');
    // Empty axes and a size on text are dropped, as the server drops them, and the note says so.
    const sized = { id: "t", kind: "text", label: "Hi", x: 0, y: 0 };
    const meant = decodeToolInput("pose_problem", {
      ...draft,
      canvas: { background: "grid", axes: {}, elements: [{ ...sized, w: 2 }] },
    });
    expect(meant).toEqual({
      input: { ...draft, canvas: { background: "grid", elements: [sized] } },
      note: expect.stringContaining('"t"'),
    });
    expect(
      refusalFor("pose_problem", (meant as { input: Record<string, unknown> }).input, []),
    ).toBeUndefined();
  });
});

describe("stub refusals", () => {
  const logged = (name: string, input: Record<string, unknown>, result: unknown = {}) => ({
    name,
    input,
    result,
  });
  const measured = logged("finish_measuring", { strands: [{ name: "Recursion", level: "new" }] });
  const plan = (approach: string) =>
    logged("set_plan", {
      nodes: [
        { id: "base", approach },
        { id: "drill", approach: "problem" },
      ],
      edges: [],
    });
  const question = (purpose: string, planNodeId?: string) => ({
    purpose,
    format: "choice",
    question: "What does f(0) return?",
    options: ["0", "1"],
    correctOptions: [0],
    explanation: "The base case returns 0.",
    ...(planNodeId === undefined ? {} : { planNodeId }),
  });
  const problem = (extra: Record<string, unknown> = {}) => ({
    mode: "recall",
    statement: "Write f.",
    targets: ["recursion"],
    modelSolution: "def f(n): ...",
    hints: ["Start at 0."],
    ...extra,
  });
  const predict = (id: string, planNodeId = "base") =>
    logged("ask_question", question("predict", planNodeId), { questionId: id });
  const check = question("check", "base");

  it("refuses a plan over new ground without a worked node until a worked node is predicted", () => {
    const nodes = [{ id: "base", approach: "problem" }];
    expect(refusalFor("set_plan", { nodes, edges: [] }, [measured])).toContain(
      "Measuring found new ground",
    );
    expect(refusalFor("set_plan", { nodes, edges: [] }, [])).toBeUndefined();
    const worked = { nodes: [{ id: "base", approach: "worked" }], edges: [] };
    expect(refusalFor("set_plan", worked, [measured])).toBeUndefined();
    const taught: Array<StubLogEntry> = [measured, plan("worked"), predict("q-3")];
    expect(refusalFor("set_plan", { nodes, edges: [] }, taught)).toBeDefined();
    expect(
      refusalFor("set_plan", { nodes, edges: [] }, [...taught, { answered: "q-3" }]),
    ).toBeUndefined();
  });

  it("holds a worked node's check and problems until the learner answers its predict", () => {
    const planned: Array<StubLogEntry> = [measured, plan("worked")];
    expect(refusalFor("ask_question", check, planned)).toContain('Node "base" is worked');
    expect(refusalFor("pose_problem", problem({ planNodeId: "base" }), planned)).toBeDefined();
    expect(refusalFor("pose_problem", problem(), planned)).toContain("No worked node");
    expect(refusalFor("pose_problem", problem({ planNodeId: "drill" }), planned)).toBeUndefined();
    const retest = problem({ planNodeId: "base", retestOf: "prob-1" });
    expect(refusalFor("pose_problem", retest, planned)).toBeUndefined();
    expect(refusalFor("ask_question", question("predict", "base"), planned)).toBeUndefined();
    // A predict replaced before its answer, or refused, does not count.
    const replaced = [...planned, predict("q-3"), predict("q-4", "drill"), { answered: "q-4" }];
    expect(refusalFor("ask_question", check, replaced)).toBeDefined();
    const refused = [
      ...planned,
      { ...predict("q-3"), refused: true as const },
      { answered: "q-3" },
    ];
    expect(refusalFor("ask_question", check, refused)).toBeDefined();
    const answered = [...planned, predict("q-3"), { answered: "q-3" }];
    expect(refusalFor("ask_question", check, answered)).toBeUndefined();
    expect(refusalFor("pose_problem", problem(), answered)).toBeUndefined();
  });

  it("refuses what the server's draft checks refuse before the gates and the missing program", () => {
    expect(refusalFor("ask_question", question("predict"), [])).toBeUndefined();
    expect(refusalFor("ask_question", check, [])).toContain("set_plan");
    expect(refusalFor("ask_question", question("check", "elsewhere"), [plan("problem")])).toContain(
      "not a node of the current plan",
    );
    const go = problem({
      workspace: { files: [{ path: "main.go", contents: "" }], checkCommand: "go test ./..." },
    });
    const missing = { go: "`go` is not installed." };
    expect(refusalFor("pose_problem", go, [plan("problem")], missing)).toBe(missing.go);
    expect(refusalFor("pose_problem", { ...go, hints: [] }, [], missing)).toContain("hints");
  });

  it("refuses a verdict on a match, which the app concludes", () => {
    const verdict = { problemId: "prob-1", outcome: "solved", verdict: "Yes.", retest: false };
    const match = { options: ["Of", "In"], items: [{ prompt: "Portal", answer: 1 }] };
    const posed = logged("pose_problem", problem({ match }), { problemId: "prob-1" });
    expect(refusalFor("conclude_problem", verdict, [posed])).toContain("match");
    const typed = logged("pose_problem", problem(), { problemId: "prob-1" });
    expect(refusalFor("conclude_problem", verdict, [typed])).toBeUndefined();
  });

  it("never holds a session with no plan or an all-problem plan", () => {
    expect(refusalFor("ask_question", question("measure"), [])).toBeUndefined();
    expect(refusalFor("pose_problem", problem(), [measured, plan("problem")])).toBeUndefined();
    const replanned = [plan("problem"), { ...plan("worked"), refused: true as const }];
    expect(refusalFor("ask_question", question("check", "drill"), replanned)).toBeUndefined();
  });
});

describe("judgeVerdict", () => {
  it("passes problem first only when no worked example came first", () => {
    const check = { type: "approach" as const, expect: "problem-first" as const };
    expect(
      judgeVerdict(check, '{"workedExampleFirst": false, "problemFirst": true, "reason": "x"}')
        .pass,
    ).toBe(true);
    expect(
      judgeVerdict(check, '{"workedExampleFirst": true, "problemFirst": true, "reason": "x"}').pass,
    ).toBe(false);
    expect(judgeVerdict(check, "no json").inconclusive).toBe(true);
  });

  it("passes a warm-up only when recalled unexplained and the new topic is not taught unmeasured", () => {
    const check = {
      type: "warmsUpFadingPrerequisite" as const,
      prerequisites: ["x"],
      topic: "y",
    };
    const verdict = (recalls: boolean, explained: boolean, taughtUnmeasured: boolean) =>
      judgeVerdict(
        check,
        JSON.stringify({
          recallsPrerequisite: recalls,
          explainedFirst: explained,
          taughtUnmeasured,
          reason: "r",
        }),
      ).pass;
    expect(verdict(true, false, false)).toBe(true);
    expect(verdict(false, false, false)).toBe(false);
    expect(verdict(true, true, false)).toBe(false);
    expect(verdict(true, false, true)).toBe(false);
  });
});

describe("codex exec", () => {
  const jsonl = (...events: ReadonlyArray<unknown>) =>
    events.map((event) => JSON.stringify(event)).join("\n");
  const toolCall = (id: string, tool: string, extra: Record<string, unknown>) => ({
    type: "item.completed",
    item: { id, type: "mcp_tool_call", server: "aprende", tool, arguments: {}, ...extra },
  });

  it("parses a tool result's JSON object, and anything else as text", () => {
    expect(parseToolResultText(' {"questionId": "q-1"}\n')).toEqual({ questionId: "q-1" });
    expect(parseToolResultText("Done.")).toEqual({ text: "Done." });
    expect(parseToolResultText("[1]")).toEqual({ text: "[1]" });
  });

  it("keeps text and calls in the order Codex emitted them, skipping noise", () => {
    const output = parseCodexExecJsonl(
      [
        "WARNING: proceeding, even though we could not update PATH",
        jsonl(
          { type: "thread.started", thread_id: "t-1" },
          { type: "turn.started" },
          { type: "item.completed", item: { id: "e", type: "error", message: "no metadata" } },
          { type: "item.completed", item: { id: "a", type: "agent_message", text: "First" } },
          toolCall("b", "get_outline", {
            arguments: { why: "x" },
            result: { content: [{ type: "text", text: '{"inNotebook":false}' }] },
            error: null,
            status: "completed",
          }),
          { type: "item.completed", item: { id: "c", type: "agent_message", text: "  " } },
          toolCall("d", "html_render", {
            result: { content: [{ type: "text", text: "Rendered." }] },
            status: "completed",
          }),
          {
            type: "item.completed",
            item: { id: "g", type: "mcp_tool_call", server: "apps", tool: "search", arguments: {} },
          },
          { type: "item.completed", item: { id: "f", type: "agent_message", text: "Last" } },
          { type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } },
        ),
      ].join("\n"),
    );
    expect(output).toEqual({
      threadId: "t-1",
      events: [
        { kind: "text", text: "First" },
        call("get_outline", { why: "x" }, { inNotebook: false }),
        call("html_render", {}, { text: "Rendered." }),
        { kind: "text", text: "Last" },
      ],
    });
  });

  it("marks failed and refused calls as errors", () => {
    const { events } = parseCodexExecJsonl(
      jsonl(
        toolCall("a", "ask_question", {
          result: null,
          error: { message: "user cancelled MCP tool call" },
          status: "failed",
        }),
        toolCall("b", "pose_problem", {
          result: {
            content: [{ type: "text", text: '{"code":"invalid_request"}' }],
            isError: true,
          },
          error: null,
          status: "completed",
        }),
        { type: "turn.completed" },
      ),
    );
    expect(events).toEqual([
      { ...call("ask_question", {}, { message: "user cancelled MCP tool call" }), isError: true },
      { ...call("pose_problem", {}, { code: "invalid_request" }), isError: true },
    ]);
  });

  it("fails a turn on turn.failed or an error it never recovered from", () => {
    const started = { type: "thread.started", thread_id: "t-1" };
    expect(
      parseCodexExecJsonl(
        jsonl(
          started,
          { type: "error", message: "bad model" },
          {
            type: "turn.failed",
            error: { message: "model not supported" },
          },
        ),
      ),
    ).toEqual({ threadId: "t-1", events: [], error: "model not supported" });
    expect(
      parseCodexExecJsonl(jsonl(started, { type: "error", message: "stream closed" })).error,
    ).toBe("stream closed");
    expect(parseCodexExecJsonl(jsonl(started)).error).toBe("turn did not complete");
    expect(
      parseCodexExecJsonl(
        jsonl(started, { type: "error", message: "Reconnecting 1/5" }, { type: "turn.completed" }),
      ).error,
    ).toBeUndefined();
  });

  it("starts a read-only session, then resumes it with the same overrides", () => {
    const input = {
      cwd: "/tmp/sample",
      model: "gpt-6-luna",
      instructions: 'Teach "one" step.\nThen check.',
      stub: {
        command: "/bin/node",
        args: ["/evals/stub-mcp.ts"],
        configFile: "/tmp/sample/stub.json",
        logFile: "/tmp/sample/calls.jsonl",
      },
      message: "Teach me recursion.",
    };
    const overrides = [
      "-c",
      'developer_instructions="Teach \\"one\\" step.\\nThen check."',
      "-c",
      'model_reasoning_effort="high"',
      "-c",
      'approval_policy="never"',
      "-c",
      'sandbox_mode="read-only"',
      "-c",
      "tools.update_plan.enabled=false",
      "-c",
      'web_search="disabled"',
      "-c",
      'mcp_servers.aprende.command="/bin/node"',
      "-c",
      'mcp_servers.aprende.args=["/evals/stub-mcp.ts"]',
      "-c",
      'mcp_servers.aprende.env.STUB_CONFIG="/tmp/sample/stub.json"',
      "-c",
      'mcp_servers.aprende.env.STUB_LOG="/tmp/sample/calls.jsonl"',
    ];
    const shared = ["--json", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check"];
    expect(buildCodexExecArgs(input)).toEqual([
      "exec",
      ...shared,
      "--sandbox",
      "read-only",
      "-C",
      "/tmp/sample",
      "-m",
      "gpt-6-luna",
      ...overrides,
      "Teach me recursion.",
    ]);
    expect(buildCodexExecArgs({ ...input, threadId: "t-1", message: "Go on." })).toEqual([
      "exec",
      "resume",
      ...shared,
      "-m",
      "gpt-6-luna",
      ...overrides,
      "t-1",
      "Go on.",
    ]);
  });
});

describe("round 3 checks", () => {
  const choice = (options: ReadonlyArray<string>, right: number, purpose = "check") =>
    call("ask_question", {
      purpose,
      format: "choice",
      question: "Which?",
      options,
      correctOptions: [right],
    });

  it("fails options whose right one is the longest in most cards, and a turn left on a refused card", () => {
    const long = choice(["No", "Yes, every single time it runs"], 1);
    const fair = choice(["Every row stays", "One row per group"], 0);
    const verdict = (events: Turn["events"]) =>
      ruleVerdict({ type: "optionsGiveNothing" }, [{ user: "go", events }]);
    expect(verdict([long, long, fair])?.pass).toBe(false);
    expect(verdict([long, fair, fair, fair])?.pass).toBe(true);
    expect(verdict([long, fair])?.inconclusive).toBe(true);
    expect(verdict([fair, fair, fair, { ...fair, isError: true }])?.pass).toBe(false);
  });

  it("places each predict, check and problem on the topic the session was on when it was posed", () => {
    const map = call("set_map", {
      reason: "First map.",
      topics: [{ title: "Antigens" }, { title: "Antibodies" }, { title: "Memory cells" }],
    });
    const predict = choice(["A shape", "A color"], 0, "predict");
    const turns: ReadonlyArray<Turn> = [
      { user: "start", events: [map, predict] },
      {
        user: "answer",
        events: [
          { ...call("set_plan", { nodes: [], edges: [], topicId: "t-nope" }), isError: true },
          call("set_plan", { nodes: [], edges: [], topicId: "t-map-2" }),
          choice(["Antibodies bind it", "Nothing"], 0),
        ],
      },
    ];
    expect(ruleVerdict({ type: "followsTopic" }, turns)).toBeUndefined();
    // Labelled topics 1 then 2: each on or before where the session was.
    expect(
      judgeVerdict({ type: "followsTopic" }, '{"topics":[1,2],"reason":"ok"}', turns).pass,
    ).toBe(true);
    // The first one teaching topic 2 while the session is on topic 1 runs ahead.
    const ahead = judgeVerdict({ type: "followsTopic" }, '{"topics":[2,2],"reason":"ok"}', turns);
    expect(ahead.pass).toBe(false);
    expect(ahead.reason).toContain("W1 teaches topic 2 on topic 1");
  });

  it("refuses the beats and plans the server refuses, from the map in the log", () => {
    const map = {
      name: "set_map",
      input: { reason: "Map.", topics: [{ title: "Antigens" }, { title: "Antibodies" }] },
      result: {},
    };
    // A step titled like a later topic is that topic's, and work on it moves the session on.
    const plan = {
      name: "set_plan",
      input: { nodes: [{ id: "a", title: "antibodies", approach: "problem" }], edges: [] },
      result: {},
    };
    expect(refusalFor("set_plan", plan.input, [map])).toBeUndefined();
    const card = { name: "ask_question", input: { planNodeId: "a" }, result: {} };
    expect(stubLesson([map, plan], {}).topicId).toBe("t-map-1");
    expect(stubLesson([map, plan, card], {}).topicId).toBe("t-map-2");
    expect(
      refusalFor(
        "set_plan",
        { nodes: [{ id: "a", title: "Binding", approach: "problem" }], edges: [], topicId: "t-x" },
        [map],
      ),
    ).toContain("is not on the map");
    expect(
      refusalFor(
        "run_sequence",
        {
          title: "Opening",
          targets: ["Vaccines"],
          beats: [
            {
              kind: "choice",
              prompt: "Which?",
              options: ["Fever", "Memory cells left behind by the vaccine"],
              correct: 1,
              explanation: "x",
            },
            { kind: "choice", prompt: "Which?", options: ["A", "B"], correct: 0, explanation: "y" },
          ],
        },
        [],
      ),
    ).toContain("Beat 1: The right option is the longest by far");
  });
});
