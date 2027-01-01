import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import {
  LEARNING_TOOL_NAMES,
  LearningSequenceBeat,
  type LearningCanvasElement,
  type LearningProblemView,
  type LearningQuestionView,
  learningAnswerMessageQuestionId,
  learningSolutionMessageProblemId,
  ThreadId,
} from "@aprende/contracts";

import {
  applyOutlineOps,
  draftMapTopics,
  answerProblem,
  checkProgram,
  conclusionProblem,
  formatAnswerMessage,
  formatLessonState,
  formatSequenceMessage,
  formatSolutionMessage,
  gradeAnswer,
  gradeCritique,
  gradeMatch,
  planProblem,
  practiceFolderName,
  problemAsMeant,
  problemDraftProblem,
  questionDraftProblem,
  sequenceDraftProblem,
  compileSequenceBeats,
  LESSON_STATE_MAX_BYTES,
  sequencePaceLine,
  sessionModeRefusedTools,
  sessionToolProblem,
  shuffleMatch,
  shuffleOptions,
  solutionProblem,
  workspaceUsesPython,
  type StoredQuestion,
} from "./learningLogic.ts";

const node = (id: string) => ({ id, title: id });

describe("planProblem", () => {
  it.each([
    [
      "accepts a DAG",
      [node("a"), node("b"), node("c")],
      [
        ["a", "b"],
        ["a", "c"],
        ["b", "c"],
      ],
      undefined,
    ],
    [
      "rejects a cycle",
      [node("a"), node("b")],
      [
        ["a", "b"],
        ["b", "a"],
      ],
      "cycle",
    ],
    ["rejects a self edge", [node("a")], [["a", "a"]], "itself"],
    ["rejects an unknown node", [node("a")], [["a", "z"]], "does not exist"],
    ["rejects duplicate ids", [node("a"), node("a")], [], "twice"],
    ["rejects an empty plan", [], [], "no nodes"],
  ] as const)("%s", (_name, nodes, edges, expected) => {
    const problem = planProblem(
      nodes,
      edges.map(([from, to]) => ({ from, to })),
    );
    if (expected === undefined) expect(problem).toBeUndefined();
    else expect(problem).toContain(expected);
  });
});

describe("questionDraftProblem", () => {
  const base = {
    purpose: "check" as const,
    format: "choice" as const,
    question: "Which is true?",
    options: ["A", "B"],
    correctOptions: [0],
    explanation: "Because.",
    planNodeId: "n1",
  };
  const plan = new Set(["n1"]);

  it("lets an opening decision restate observations without mistaking shared facts for a copied answer", () => {
    // A learner asked to practice giving feedback. The point was to report what
    // happened and its impact without guessing the other person's motives.
    const opening = {
      purpose: "measure",
      format: "choice",
      question:
        "Twice at dinner, a friend jumped in before you finished a story. You lost your train of thought. Which opening best explains what went wrong without guessing why they did it?",
      options: [
        "“When you jumped in twice, I lost my train of thought.”",
        "“When you got impatient, I felt rushed to finish my story.”",
        "“I felt like you weren’t interested in what I was saying.”",
      ],
      correctOptions: [0],
      explanation: "Naming the interruption explains its effect.",
    } as const;
    expect(questionDraftProblem(opening, null, "lesson")).toBeUndefined();
    expect(
      questionDraftProblem(
        {
          ...opening,
          question:
            "The right wording is WHEN you jumped in twice — I lost my train of thought. Which one?",
        },
        null,
        "lesson",
      ),
    ).toContain("The question already says");
    expect(
      questionDraftProblem(
        {
          ...opening,
          frame: "When you jumped in twice, I lost my train of thought.",
        },
        null,
        "lesson",
      ),
    ).toContain("The frame already says");
    expect(
      questionDraftProblem(
        {
          ...opening,
          purpose: "check",
          planNodeId: "n1",
        },
        plan,
        "lesson",
      ),
    ).toContain("The question already says");
    expect(
      questionDraftProblem(
        {
          ...opening,
          options: [opening.options[0], "Wait.", "Move on."],
        },
        null,
        "lesson",
      ),
    ).toContain("longest by far");
  });

  // From a live session: a definition right before a predict on it, and a right option far longer than the rest.
  const memoryCell = {
    ...base,
    purpose: "predict" as const,
    question: "A memory B cell meets its matching antigen. What does that cell most likely do?",
    options: [
      "Quickly turns into antibody-making cells",
      "Waits for a new vaccine dose",
      "Destroys the antigen by itself",
      "Stays inactive until a fever starts",
    ],
  };
  it.each([
    ["accepts a valid check", base, plan, "lesson", undefined],
    [
      "keeps explanations independent of option order",
      { ...base, explanation: "Option B changes the denominator." },
      plan,
      "lesson",
      "shuffled",
    ],
    [
      "allows ordinal subject matter",
      { ...base, explanation: "The first coordinate doubles." },
      plan,
      "lesson",
      undefined,
    ],
    [
      "limits the combined setup and question",
      { ...base, frame: "one ".repeat(33) },
      plan,
      "lesson",
      "35 words",
    ],
    ["limits options", { ...base, options: ["A", "one ".repeat(13)] }, plan, "lesson", "12 words"],
    [
      "limits the reveal",
      { ...base, explanation: "One. Two. Three." },
      plan,
      "lesson",
      "sentences",
    ],
    [
      "blocks unrequested text",
      {
        ...base,
        format: "recall",
        options: undefined,
        correctOptions: undefined,
        modelAnswer: "x",
      },
      plan,
      "lesson",
      "writing",
    ],

    ["accepts a predict whose options give nothing away", memoryCell, plan, "lesson", undefined],
    [
      "refuses a frame that says the right option",
      {
        ...memoryCell,
        frame:
          "Memory B cells are the ones that, on seeing their antigen again, quickly turn into antibody-making cells.",
      },
      plan,
      "lesson",
      "The frame already says the right option",
    ],
    [
      "refuses a frame that says the right option and brushes a wrong one",
      {
        ...memoryCell,
        frame:
          "Rather than waiting, memory B cells that see their antigen again quickly turn into antibody-making cells.",
      },
      plan,
      "lesson",
      "The frame already says the right option",
    ],
    [
      "refuses a frame that says the right option in another language",
      {
        ...base,
        frame: "Wenn der Kolben das Gas zusammenpresst, steigt der Druck.",
        question: "Was passiert mit dem Druck?",
        options: ["Der Druck steigt", "Die Temperatur sinkt", "Das Volumen bleibt"],
      },
      plan,
      "lesson",
      "The frame already says the right option",
    ],
    // A question that names the options, or an article another language shares, settles nothing.
    ...(
      [
        [
          "Which is larger, one half or two thirds?",
          ["One half", "Two thirds", "They are equal"],
          1,
        ],
        [
          "For lookups by key, is a hash map or a linked list faster?",
          ["Hash map", "Linked list", "Both take the same time"],
          0,
        ],
        [
          "Was passiert mit dem Druck, wenn der Kolben das Gas zusammenpresst?",
          ["Der Druck steigt", "Die Temperatur sinkt", "Das Volumen bleibt"],
          0,
        ],
      ] as const
    ).map(
      ([question, options, right]) =>
        [
          `keeps "${question}"`,
          { ...base, question, options: [...options], correctOptions: [right] },
          plan,
          "lesson",
          undefined,
        ] as const,
    ),
    [
      "keeps a frame that sets up the case without its answer",
      {
        ...memoryCell,
        frame:
          "After infection, memory cells remain. Each carries a receptor for one antigen shape.",
      },
      plan,
      "lesson",
      undefined,
    ],
    [
      "refuses a right option conspicuously the longest",
      {
        ...memoryCell,
        options: ["Dies", "Waits", "Quickly turns into antibody-making cells", "Hides"],
        correctOptions: [2],
      },
      plan,
      "lesson",
      "longest by far",
    ],
    [
      "keeps a right option slightly longer than the rest",
      {
        ...memoryCell,
        options: [
          "Becomes a memory T cell instead",
          "Waits for a helper signal",
          "Turns into antibody-making cells",
        ],
        correctOptions: [2],
      },
      plan,
      "lesson",
      undefined,
    ],
    [
      "leaves a card with several right options alone",
      {
        ...memoryCell,
        options: ["A short one", "A very much longer option here"],
        correctOptions: [0, 1],
        allowMultiple: true,
      },
      plan,
      "lesson",
      undefined,
    ],
    [
      "needs a committed answer when graded",
      { ...base, correctOptions: [] },
      plan,
      "lesson",
      "committed",
    ],
    [
      "needs an explanation when graded",
      { ...base, explanation: undefined },
      plan,
      "lesson",
      "explanation",
    ],
    [
      "refuses grading a goal question",
      { ...base, purpose: "goal" as const },
      plan,
      "lesson",
      "not graded",
    ],
    [
      "needs the plan node once a plan exists",
      { ...base, planNodeId: undefined },
      plan,
      "lesson",
      "planNodeId",
    ],
    ["refuses an unknown plan node", { ...base, planNodeId: "zz" }, plan, "lesson", "not a node"],
    [
      "accepts a prediction on a worked review before a plan exists",
      { ...base, purpose: "predict" as const, planNodeId: undefined },
      null,
      "lesson",
      undefined,
    ],
    [
      "refuses a made-up node on a standalone prediction",
      { ...base, purpose: "predict" as const },
      null,
      "lesson",
      "planNodeId needs a plan",
    ],
    [
      "requires a prediction to identify the node once the lesson has a plan",
      { ...base, purpose: "predict" as const, planNodeId: undefined },
      plan,
      "lesson",
      "planNodeId",
    ],
    [
      "allows quick checks without a plan",
      { ...base, planNodeId: undefined },
      null,
      "lesson",
      undefined,
    ],
    [
      "refuses a plan node before a plan exists",
      { ...base, purpose: "measure" as const },
      null,
      "lesson",
      "planNodeId needs a plan",
    ],
    [
      "measures before a plan exists",
      { ...base, purpose: "measure" as const, planNodeId: undefined },
      null,
      "lesson",
      undefined,
    ],
    [
      "needs allowMultiple for several answers",
      { ...base, correctOptions: [0, 1] },
      plan,
      "lesson",
      "allowMultiple",
    ],
    ["refuses duplicate options", { ...base, options: ["A", "A"] }, plan, "lesson", "same"],
    [
      "needs a model answer for graded recall",
      { ...base, format: "recall" as const, options: undefined, correctOptions: undefined },
      plan,
      "lesson",
      "modelAnswer",
    ],
    [
      "drills a check on no plan and no node",
      { ...base, planNodeId: undefined },
      null,
      "drill",
      undefined,
    ],
    [
      "asks a teach-back check on no plan and no node",
      { ...base, planNodeId: undefined },
      null,
      "teachback",
      undefined,
    ],
    [
      "still refuses a node a drill names without a plan",
      base,
      null,
      "drill",
      "leave out planNodeId",
    ],
    [
      "refuses a node on a teach-back's measure question, pointing away from set_plan",
      { ...base, purpose: "measure" as const },
      null,
      "teachback",
      "A teach-back has no plan: leave out planNodeId.",
    ],
    [
      "refuses a node on a drill's goal question, pointing away from set_plan",
      { ...base, purpose: "goal" as const, correctOptions: undefined, explanation: undefined },
      null,
      "drill",
      "A drill has no plan: leave out planNodeId.",
    ],
    [
      "still refuses a teach-back's predict, which has no plan",
      { ...base, purpose: "predict" as const, planNodeId: undefined },
      null,
      "teachback",
      "no plan to predict on",
    ],
  ] as const)("%s", (_name, draft, nodes, mode, expected) => {
    const problem = questionDraftProblem(draft, nodes, mode);
    if (expected === undefined) expect(problem).toBeUndefined();
    else expect(problem).toContain(expected);
  });
});

describe("sequenceDraftProblem", () => {
  it("creates only a valid first lesson step and keeps retries and drills in scope", () => {
    const run = {
      title: "Match the parity",
      targets: ["Parity"],
      planNodeId: "parity",
      beats: [3, 6, 9].map((n) => ({
        kind: "choice" as const,
        prompt: `Is ${n} odd?`,
        options: ["Yes", "No"],
        correct: n % 2 === 1 ? 0 : 1,
        explanation: "Look at the final digit.",
      })),
    };
    expect(sequenceDraftProblem(run, null, "lesson")).toBeUndefined();
    expect(sequenceDraftProblem({ ...run, planNodeId: "x".repeat(81) }, null, "lesson")).toContain(
      "80",
    );
    expect(sequenceDraftProblem({ ...run, preload: true }, null, "lesson")).toContain(
      "first linked",
    );
    expect(sequenceDraftProblem(run, new Set(["other"]), "lesson")).toContain("not a node");
    expect(sequenceDraftProblem(run, null, "drill")).toContain("no plan");
  });

  it("accepts tappable blanks, shuffles their key and retires typed beats from new sequences", () => {
    const blank = {
      kind: "cloze" as const,
      prompt: "One quarter of 64 is ___.",
      options: ["16", "8", "4"],
      correct: 0,
      explanation: "Divide the total by four.",
    };
    const check = {
      ...blank,
      kind: "choice" as const,
      prompt: "How many quarters in two?",
      correct: 1,
    };
    const review = (second: LearningSequenceBeat, planNodeId?: string) =>
      sequenceDraftProblem(
        { title: "A quarter", targets: ["p-quarter"], beats: [check, second], planNodeId },
        new Set(["q"]),
        "lesson",
      );
    const decode = Schema.decodeUnknownSync(LearningSequenceBeat);
    expect(review(decode(blank))).toBeUndefined();
    expect(
      review({ ...check, explanation: "The first question asks whether they noticed." }),
    ).toContain("shuffled");
    expect(review({ ...blank, explanation: "La segunda opción divide por cuatro." })).toContain(
      "shuffled",
    );
    expect(review(blank, "q")).toContain("3 to 5");
    expect(review({ ...blank, prompt: "Which?" })).toContain("exactly one");
    expect(
      review({
        kind: "order",
        prompt: "Put these numbers in ascending order.",
        items: ["1", "2", "2 "],
        explanation: "Start with the smallest number.",
      }),
    ).toContain("duplicate");
    expect(review({ ...blank, prompt: "___ or ___?" })).toContain("exactly one");
    expect(review({ ...blank, options: ["16", "16"] })).toContain("duplicate");
    expect(review({ ...blank, prompt: "one ".repeat(35) + "___" })).toContain("35 words");
    expect(review({ ...blank, explanation: "One. Two. Three." })).toContain("sentences");
    expect(review({ ...blank, options: ["16", "one ".repeat(13)] })).toContain("12 words");
    expect(() => decode({ ...blank, kind: "predict" })).toThrow();
    expect(() => decode({ ...blank, kind: "faded_blank" })).toThrow();
    const compiled = compileSequenceBeats([blank], "stable")[0]!;
    expect(compiled.kind).toBe("cloze");
    if (compiled.kind === "cloze") expect(compiled.options[compiled.correct]).toBe("16");
  });
  it("distinguishes successful review from a verified step in the tutor's next turn", () => {
    const beats = compileSequenceBeats(
      [2, 4, 6].map((n) => ({
        kind: "choice",
        prompt: `Is ${n} even?`,
        options: ["Yes", "No"],
        correct: 0,
        explanation: "It divides evenly by two.",
      })),
      "test",
    );
    const input = {
      id: "test",
      title: "Even numbers",
      targets: [],
      beats,
      pausedAtBeat: null,
      results: beats.map((_, beatIndex) => ({
        beatIndex,
        passed: true,
        skipped: false,
        attempts: 1,
        response: "Yes",
        durationMs: 600,
      })),
    };
    expect(formatSequenceMessage({ ...input, planNodeId: null })).toContain("warm-up");
    expect(formatSequenceMessage({ ...input, planNodeId: "even" })).toContain("close this step");
  });
  // From a live opening: beat 1's explanation names what beat 2 asks for.
  const beats = [
    {
      kind: "choice" as const,
      prompt:
        "Months after a vaccine, which part of the immune system answers a real infection quickly?",
      options: ["Antibodies still at their peak", "Memory cells left by the vaccine", "A fever"],
      correct: 1,
      explanation:
        "The vaccine leaves behind memory cells. When the real germ shows up they recognize its shape and multiply fast.",
    },
    {
      kind: "choice" as const,
      prompt: "What happens when the immune system meets the germ a second time?",
      options: [
        "It starts from scratch, as slowly as before",
        "Memory cells recognize its shape and multiply fast",
        "It ignores the germ it already met",
      ],
      correct: 1,
      explanation: "A second meeting is faster because of memory.",
    },
  ];
  const draft = { title: "Opening", targets: ["Vaccines"], beats };

  it("refuses a beat whose answer an earlier beat's explanation gives", () => {
    expect(sequenceDraftProblem(draft, null, "lesson")).toContain(
      "Beat 2: Beat 1's explanation, shown before Beat 2 is answered, already says the right option",
    );
  });

  it("accepts the same beats once the explanation keeps to its own beat", () => {
    const own = [
      { ...beats[0]!, explanation: "Antibodies fade within weeks; what lasts is a trained cell." },
      beats[1]!,
    ];
    expect(sequenceDraftProblem({ ...draft, beats: own }, null, "lesson")).toBeUndefined();
  });

  it("refuses a choice beat whose right option is conspicuously the longest", () => {
    const long = [
      { ...beats[0]!, options: ["Fever", "Memory cells left behind by the vaccine", "Skin"] },
      beats[1]!,
    ];
    expect(
      sequenceDraftProblem(
        { ...draft, beats: [long[0]!, { ...long[1]!, explanation: "x" }] },
        null,
        "lesson",
      ),
    ).toContain("Beat 1: The right option is the longest by far");
  });
});

describe("grading", () => {
  const question = { format: "choice" as const, correctOptions: [0, 2] };

  it("needs exactly the correct set", () => {
    expect(gradeAnswer(question, [2, 0], false)).toBe(true);
    expect(gradeAnswer(question, [0], false)).toBe(false);
    expect(gradeAnswer(question, [0, 1, 2], false)).toBe(false);
  });

  it("counts don't know as wrong and leaves ungraded questions ungraded", () => {
    expect(gradeAnswer(question, [], true)).toBe(false);
    expect(gradeAnswer({ format: "choice", correctOptions: [] }, [1], false)).toBeNull();
    expect(gradeAnswer({ format: "recall", correctOptions: [] }, [], false)).toBeNull();
  });

  it("refuses answers that pick nothing or too much", () => {
    const single = {
      purpose: "check" as const,
      format: "choice" as const,
      options: ["A", "B"],
      allowMultiple: false,
    };
    expect(answerProblem(single, { selectedOptions: [], dontKnow: false })).toBeDefined();
    expect(answerProblem(single, { selectedOptions: [0, 1], dontKnow: false })).toBeDefined();
    expect(answerProblem(single, { selectedOptions: [5], dontKnow: false })).toBeDefined();
    expect(answerProblem(single, { selectedOptions: [], dontKnow: true })).toBeUndefined();
    const recall = {
      purpose: "check" as const,
      format: "recall" as const,
      options: [],
      allowMultiple: false,
    };
    expect(
      answerProblem(recall, { selectedOptions: [], text: "  ", dontKnow: false }),
    ).toBeDefined();
  });

  it("takes a sketch, alone or with words, only on a recall question the tutor grades", () => {
    const sketch = { type: "image", id: "pending-1", name: "drawing.png" } as const;
    const recall = {
      purpose: "check" as const,
      format: "recall" as const,
      options: [],
      allowMultiple: false,
    };
    expect(answerProblem(recall, { selectedOptions: [], sketch, dontKnow: false })).toBeUndefined();
    expect(
      answerProblem(recall, { selectedOptions: [], text: "A cache.", sketch, dontKnow: false }),
    ).toBeUndefined();
    expect(answerProblem(recall, { selectedOptions: [], sketch, dontKnow: true })).toBe(
      "An answer of I don't know takes no sketch.",
    );
    for (const question of [
      { ...recall, purpose: "goal" as const },
      { ...recall, format: "choice" as const, options: ["A"] },
    ])
      expect(
        answerProblem(question, { selectedOptions: [0], text: "Mine.", sketch, dontKnow: false }),
      ).toBe("This question takes no sketch.");
  });
});

describe("matching", () => {
  const committed = {
    options: ["Azure Arc", "Azure VMware Solution", "Azure Stack HCI", "Azure Migrate"],
    items: [
      { prompt: "Servers on-premises and in Google Cloud", answer: 0, target: "p-arc" },
      { prompt: "Everything on vSphere", answer: 1, target: "p-avs" },
      { prompt: "Kubernetes in another cloud", answer: 0, target: "p-arc" },
    ],
  };
  const targets = [
    { name: "Azure Arc", propositionId: "p-arc" },
    { name: "Azure VMware Solution", propositionId: "p-avs" },
  ];
  const shown = shuffleMatch(committed, "prob-seed");
  const answerNames = shown.items.map((item) => shown.options[item.answer]!);
  const picksFor = (names: ReadonlyArray<string | null>) => ({
    gaveUp: false,
    picks: names.map((name) => (name === null ? null : shown.options.indexOf(name))),
  });

  it("shuffles the options per problem and keeps each item's answer on its option", () => {
    expect(shuffleMatch(committed, "prob-seed")).toEqual(shown);
    expect(shown.options).not.toEqual(committed.options);
    expect(shown.options.toSorted()).toEqual(committed.options.toSorted());
    expect(answerNames).toEqual(["Azure Arc", "Azure VMware Solution", "Azure Arc"]);
    expect(shown.items.map((item) => item.prompt)).toEqual(committed.items.map((i) => i.prompt));
  });

  it.each([
    [
      "every item right as solved",
      ["Azure Arc", "Azure VMware Solution", "Azure Arc"],
      "solved",
      [],
    ],
    [
      "partial, failing the wrong item's target",
      ["Azure Arc", "Azure Arc", "Azure Arc"],
      "partial",
      ["p-avs"],
    ],
    [
      "missed, with don't know counted wrong",
      [null, "Azure Arc", "Azure Migrate"],
      "missed",
      ["p-arc", "p-avs"],
    ],
  ] as const)("grades %s", (_name, names, outcome, failed) => {
    const graded = gradeMatch(shown, targets, picksFor(names));
    expect(graded.outcome).toBe(outcome);
    expect(graded.failedTargets).toEqual(failed);
  });

  it("counts a give-up as missed whatever was picked", () => {
    const graded = gradeMatch(shown, targets, { ...picksFor(answerNames), gaveUp: true });
    expect(graded).toMatchObject({ outcome: "missed", results: [false, false, false] });
    expect(graded.verdict).toBe("0 of 3 right.");
  });

  it("fails only the targets that wrong items name", () => {
    const untargeted = {
      ...shown,
      items: shown.items.map(({ target: _, ...item }) => item),
    };
    const wrong = picksFor(["Azure Arc", "Azure Arc", "Azure Arc"]);
    expect(gradeMatch(untargeted, targets.slice(0, 1), wrong).failedTargets).toEqual([]);
    expect(gradeMatch(untargeted, targets, wrong).failedTargets).toEqual([]);
    const named = [{ name: "Azure Arc", propositionId: null }, targets[1]!];
    expect(gradeMatch(shown, named, picksFor([null, null, null])).failedTargets).toEqual(["p-avs"]);
    // A sole target is never named, even by its items: its outcome alone schedules it.
    expect(gradeMatch(shown, targets.slice(1), wrong).failedTargets).toEqual([]);
  });

  it("refuses the tutor's verdict on a problem the app graded", () => {
    expect(conclusionProblem({ outcome: "solved", appGraded: true })).toContain("match");
    expect(conclusionProblem({ outcome: "solved", appGraded: false })).toBeUndefined();
  });
});

describe("shuffleOptions", () => {
  const options = ["alpha", "beta", "gamma", "delta", "epsilon"];

  it("keeps each correct index pointing at the same option, deterministically per seed", () => {
    const first = shuffleOptions(options, [1, 3], "q-seed");
    expect(shuffleOptions(options, [1, 3], "q-seed")).toEqual(first);
    expect(first.options.toSorted()).toEqual(options.toSorted());
    expect(first.correctOptions.map((index) => first.options[index]).toSorted()).toEqual([
      "beta",
      "delta",
    ]);
  });
});

describe("formatAnswerMessage", () => {
  const question: StoredQuestion = {
    id: "q-123",
    purpose: "check",
    format: "choice",
    prompt: "Which is true?",
    options: ["One", "Two"],
    correctOptions: [1],
    allowMultiple: false,
    modelAnswer: null,
    explanation: "Two is true.",
  };

  it("names the question so the client can recognize the message", () => {
    const text = formatAnswerMessage(question, {
      selectedOptions: [0],
      dontKnow: false,
      correct: false,
      answeredAt: "2026-11-04T00:00:00.000Z",
    });
    expect(learningAnswerMessageQuestionId(text)).toBe("q-123");
    expect(text).toContain("Their answer: A) One");
    expect(text).toContain("Result: incorrect. Correct: B) Two");
    expect(text).toContain("No second question");
    expect(learningAnswerMessageQuestionId("Hello [Answer to question q-1]")).toBeNull();
  });

  it("hands a request for help to the next teaching step without assigning a wrong guess", () => {
    const unsure = {
      selectedOptions: [],
      dontKnow: true,
      correct: false,
      answeredAt: "2026-11-04T00:00:00.000Z",
    };
    const opening = formatAnswerMessage({ ...question, purpose: "measure" }, unsure);
    expect(learningAnswerMessageQuestionId(opening)).toBe(question.id);
    expect(opening).toContain("Their answer: I don't know.");
    expect(opening).toContain("Already shown: B) Two\nTwo is true.");
    expect(opening).not.toContain("incorrect");
    expect(opening).toContain("missing rule");
    const prediction = formatAnswerMessage({ ...question, purpose: "predict" }, unsure);
    expect(prediction).toContain("run_sequence");
    expect(prediction).not.toContain("ask_question");
    expect(formatAnswerMessage(question, unsure)).not.toContain("pose_problem");
  });

  it("tells the tutor a sketch is attached, and what to grade", () => {
    const recall: StoredQuestion = {
      ...question,
      format: "recall",
      options: [],
      correctOptions: [],
      modelAnswer: "The cache sits before the database.",
    };
    const sketch = {
      type: "image",
      id: "thread-1-sketch" as never,
      name: "drawing.png",
      mimeType: "image/png",
      sizeBytes: 4,
    } as const;
    const answer = (fields: { readonly text?: string; readonly sketch?: typeof sketch }) =>
      formatAnswerMessage(recall, {
        selectedOptions: [],
        dontKnow: false,
        correct: null,
        answeredAt: "2026-11-04T00:00:00.000Z",
        ...fields,
      })
        .split("\n")
        .slice(2);
    expect(answer({ text: "Before the database." })).toEqual([
      "Their answer: Before the database.",
      "Result: not graded by the app. Grade it against your model answer.",
    ]);
    expect(answer({ text: "Before the database.", sketch })).toEqual([
      "Their answer: Before the database.",
      "Their sketch is attached as an image.",
      "Result: not graded by the app. Grade their words and their sketch against your model answer.",
    ]);
    expect(answer({ sketch })).toEqual([
      "They answered with a sketch alone, attached as an image.",
      "Result: not graded by the app. Grade their sketch against your model answer.",
    ]);
  });
});

const file = (path: string) => ({ path, contents: "" });

describe("practiceFolderName", () => {
  it("makes a readable slug with the problem's short id", () => {
    expect(practiceFolderName("Fizz Buzz, día 1!", "prob-1a2b3c4d-5e6f")).toBe(
      "fizz-buzz-dia-1-1a2b3c4d",
    );
    expect(practiceFolderName("¿?", "prob-0000aaaa-1")).toBe("problem-0000aaaa");
  });
});

describe("checkProgram", () => {
  it.each([
    ["go test ./...", "go"],
    ["  python3 -m unittest", "python3"],
    ["cargo", "cargo"],
    // Paths, assignments and quoting are left to the shell, so nothing is looked up.
    ["./run.sh", undefined],
    ["FOO=1 go test", undefined],
    ['"my tool" --check', undefined],
    ["", undefined],
  ])("reads the program of %j", (command, program) => {
    expect(checkProgram(command)).toBe(program);
  });
});

describe("workspaceUsesPython", () => {
  it.each([
    [["main.py"], null, true],
    [["main.js"], "python3 -m unittest", true],
    [["main.js"], "node --test", false],
    [["copy.txt"], "cpython-lint", false],
  ])("for files %j and check %j is %j", (files, checkCommand, uses) => {
    expect(workspaceUsesPython({ files, checkCommand })).toBe(uses);
  });
});

const sort = (answers: ReadonlyArray<number>) =>
  answers.map((answer, index) => ({ prompt: `Item ${index + 1}`, answer }));
const services = (count: number, answers: ReadonlyArray<number>) => ({
  options: ["Azure Arc", "Azure VMware Solution", "Azure Stack HCI"],
  items: sort(answers).slice(0, count),
});

describe("problemDraftProblem", () => {
  const canvas = (elements: ReadonlyArray<LearningCanvasElement>) => ({
    background: "blank" as const,
    elements,
  });
  const box = (id: string, x = 1, y = 1) => ({ id, kind: "box" as const, x, y });
  const base = {
    mode: "compose" as const,
    written: "writing" as const,
    statement: "Order these tasks.",
    targets: ["p-edges"],
    modelSolution: "A, then B, then C.",
    hints: ["Start with what has no prerequisites."],
  };

  it.each([
    ["refuses an implicit text box", { ...base, written: undefined }, "writing"],
    ["allows a requested proof", { ...base, written: "proof" }, undefined],
    [
      "bounds the reveal for a tap even when written was also set",
      {
        ...base,
        critique: { steps: [{ content: "x = 2" }, { content: "x + 1 = 4" }], flawedSteps: [1] },
        modelSolution: "One. Two. Three.",
      },
      "sentences",
    ],
    ["refuses a long prompt", { ...base, statement: "one ".repeat(36) }, "35 words"],
    ["refuses a wall of hints", { ...base, hints: ["one ".repeat(36)] }, "35 words"],
    ["needs a model solution", { ...base, modelSolution: "  " }, "modelSolution"],
    ["needs a hint", { ...base, hints: [] }, "1 to 3"],
    ["takes at most three hints", { ...base, hints: ["a", "b", "c", "d"] }, "1 to 3"],
    ["refuses an empty hint", { ...base, hints: ["a", " "] }, "empty"],
    ["needs a target", { ...base, targets: [] }, "target"],
    [
      "accepts a workspace of relative paths",
      { ...base, workspace: { files: [file("main.py"), file("tests/test_main.py")] } },
      undefined,
    ],
    ["needs a starter file", { ...base, workspace: { files: [] } }, "1 to 20"],
    [
      "takes at most twenty starter files",
      { ...base, workspace: { files: Array.from({ length: 21 }, (_, i) => file(`f${i}.py`)) } },
      "1 to 20",
    ],
    ["refuses an absolute path", { ...base, workspace: { files: [file("/etc/x")] } }, "relative"],
    ["refuses a drive path", { ...base, workspace: { files: [file("C:/x.py")] } }, "relative"],
    ["refuses climbing out", { ...base, workspace: { files: [file("a/../../x.py")] } }, '".."'],
    ["refuses a dot part", { ...base, workspace: { files: [file("./x.py")] } }, '"."'],
    ["refuses backslashes", { ...base, workspace: { files: [file("a\\x.py")] } }, "/"],
    ["refuses a colon", { ...base, workspace: { files: [file("ab:c.py")] } }, "character"],
    [
      "refuses the same path in another case",
      { ...base, workspace: { files: [file("Main.py"), file("main.py")] } },
      "clashes",
    ],
    [
      "refuses a file that is another's folder",
      { ...base, workspace: { files: [file("lib"), file("lib/x.py")] } },
      "clashes",
    ],
    [
      "refuses a huge file",
      { ...base, workspace: { files: [{ path: "x.py", contents: "x".repeat(100_001) }] } },
      "longer",
    ],
    [
      "refuses a blank check command",
      { ...base, workspace: { files: [file("x.py")], checkCommand: " " } },
      "checkCommand",
    ],
    ["accepts parts", { ...base, parts: ["Type of `a`", "Type of `b`"] }, undefined],
    ["refuses a single part", { ...base, parts: ["Type of `a`"] }, "2 to 8"],
    [
      "takes at most eight parts",
      { ...base, parts: Array.from({ length: 9 }, (_, i) => `Part ${i}`) },
      "2 to 8",
    ],
    ["refuses an empty part", { ...base, parts: ["Type of `a`", " "] }, "empty"],
    ["refuses a part that carries the setup", { ...base, parts: ["a", "x".repeat(301)] }, "300"],
    [
      "refuses parts on a workspace problem",
      { ...base, parts: ["a", "b"], workspace: { files: [file("main.py")] } },
      "files",
    ],
    ["accepts a match with a distractor", { ...base, match: services(2, [0, 1]) }, undefined],
    [
      "accepts a sort that reuses its options, in any mode",
      { ...base, mode: "recall", match: { options: ["Of", "In"], items: sort([1, 0, 0, 1, 0]) } },
      undefined,
    ],
    [
      "refuses a one-to-one pairing, whose last pick follows by elimination",
      { ...base, match: { options: ["Arc", "AVS"], items: sort([1, 0]) } },
      "elimination",
    ],
    ["needs two options", { ...base, match: { options: ["Arc"], items: sort([0, 0]) } }, "2 to 8"],
    [
      "takes at most eight options",
      {
        ...base,
        match: { options: Array.from({ length: 9 }, (_, i) => `o${i}`), items: sort([0, 0]) },
      },
      "2 to 8",
    ],
    ["needs two items", { ...base, match: services(1, [0]) }, "2 to 8"],
    [
      "refuses the same option twice",
      { ...base, match: { options: ["Arc", " arc", "AVS"], items: sort([0, 2]) } },
      "same",
    ],
    [
      "refuses an empty option",
      { ...base, match: { options: ["Arc", " ", "AVS"], items: sort([0, 2]) } },
      "empty",
    ],
    [
      "refuses an option that is a sentence",
      { ...base, match: { options: ["Arc", "x".repeat(101), "AVS"], items: sort([0, 2]) } },
      "100",
    ],
    ["refuses an answer past the options", { ...base, match: services(2, [0, 3]) }, "index"],
    [
      "refuses an item target the problem does not practice",
      {
        ...base,
        match: {
          options: ["Arc", "AVS", "HCI"],
          items: [...sort([0]), { prompt: "b", answer: 1, target: "p-x" }],
        },
      },
      "p-x",
    ],
    [
      "refuses a match with parts",
      { ...base, parts: ["a", "b"], match: services(2, [0, 1]) },
      "no parts or workspace",
    ],
    [
      "accepts a canvas of shapes, text and arrows",
      {
        ...base,
        canvas: canvas([
          box("client"),
          { ...box("server", 8), label: "Server", w: 4, h: 2, fixed: true },
          { id: "note", kind: "text", label: "Draw the cache", x: 0, y: 23 },
          { id: "call", kind: "arrow", from: "client", to: "server", label: "HTTP" },
        ]),
      },
      undefined,
    ],
    [
      "accepts a canvas that gives no elements",
      { ...base, canvas: { background: "grid" } },
      undefined,
    ],
    [
      "accepts a self-loop and a box that reaches the grid's edge",
      {
        ...base,
        canvas: canvas([
          // A box is 4 by 2 cells unless it says otherwise.
          box("idle", 20, 22),
          { id: "tick", kind: "arrow", from: "idle", to: "idle" },
        ]),
      },
      undefined,
    ],
    [
      "refuses an arrow that points at an arrow",
      {
        ...base,
        canvas: canvas([
          box("a"),
          box("b", 8),
          { id: "ab", kind: "arrow", from: "a", to: "b" },
          { id: "back", kind: "arrow", from: "b", to: "ab" },
        ]),
      },
      'points at "ab"',
    ],
    [
      "refuses a width of zero",
      { ...base, canvas: canvas([{ ...box("a"), w: 0 }]) },
      "w and h must be whole grid cells",
    ],
    [
      "refuses a negative height",
      { ...base, canvas: canvas([{ ...box("a"), h: -2 }]) },
      "w and h must be whole grid cells",
    ],
    [
      "refuses a box that runs off the grid",
      { ...base, canvas: canvas([box("a", 21)]) },
      "runs off",
    ],
    [
      "refuses a size that runs off the grid",
      { ...base, canvas: canvas([{ ...box("a", 0, 20), h: 5 }]) },
      "runs off",
    ],
    [
      "refuses an axis bound that is not a number",
      {
        ...base,
        canvas: {
          background: "axes",
          axes: { xMin: -Infinity, xMax: Infinity },
          elements: [],
        },
      },
      "xMin below xMax",
    ],
    [
      "accepts axes on an axes background",
      {
        ...base,
        canvas: { background: "axes", axes: { xLabel: "t (s)", xMin: 0, xMax: 10 }, elements: [] },
      },
      undefined,
    ],
    [
      "refuses a canvas with parts",
      { ...base, parts: ["a", "b"], canvas: canvas([]) },
      "no parts, workspace or match",
    ],
    [
      "refuses a canvas with a workspace",
      { ...base, workspace: { files: [file("main.py")] }, canvas: canvas([]) },
      "no parts, workspace or match",
    ],
    [
      "refuses a canvas with a match",
      { ...base, match: services(2, [0, 1]), canvas: canvas([]) },
      "no parts, workspace or match",
    ],
    [
      "takes at most forty starter elements",
      { ...base, canvas: canvas(Array.from({ length: 41 }, (_, i) => box(`b${i}`))) },
      "at most 40",
    ],
    [
      "refuses two elements with one id",
      { ...base, canvas: canvas([box("a"), box("a", 5)]) },
      'share the id "a"',
    ],
    [
      "refuses an arrow to an element that is not there",
      { ...base, canvas: canvas([box("a"), { id: "ab", kind: "arrow", from: "a", to: "zz" }]) },
      '"zz"',
    ],
    [
      "refuses an arrow without both ends",
      { ...base, canvas: canvas([box("a"), { id: "ab", kind: "arrow", from: "a" }]) },
      "from and to",
    ],
    [
      "refuses an id that cannot name an element",
      { ...base, canvas: canvas([box("the client")]) },
      "letters, digits",
    ],
    ["refuses a position off the grid", { ...base, canvas: canvas([box("a", 24)]) }, "0 to 23"],
    [
      "refuses text without its words",
      { ...base, canvas: canvas([{ id: "t", kind: "text", x: 0, y: 0 }]) },
      "needs a label",
    ],
    [
      "refuses a label that is a sentence",
      { ...base, canvas: canvas([{ ...box("a"), label: "x".repeat(81) }]) },
      "80",
    ],
    [
      "refuses axes on a blank background",
      { ...base, canvas: { ...canvas([]), axes: { xLabel: "t" } } },
      'background "axes"',
    ],
    [
      "refuses an axis range that runs backwards",
      { ...base, canvas: { background: "axes", axes: { yMin: 5, yMax: 1 }, elements: [] } },
      "below",
    ],
  ] as const)("%s", (_name, draft, expected) => {
    const problem = problemDraftProblem(draft, null, "lesson");
    if (expected === undefined) expect(problem).toBeUndefined();
    else expect(problem).toContain(expected);
  });

  it.each([
    ["accepts a plan node", { ...base, planNodeId: "n1" }, new Set(["n1"]), "lesson", undefined],
    ["accepts no plan node once a plan exists", base, new Set(["n1"]), "lesson", undefined],
    [
      "refuses an unknown plan node",
      { ...base, planNodeId: "zz" },
      new Set(["n1"]),
      "lesson",
      "not a node",
    ],
    [
      "refuses a plan node before a plan exists",
      { ...base, planNodeId: "n1" },
      null,
      "lesson",
      "set_plan",
    ],
    [
      "refuses a drill's plan node, pointing away from set_plan",
      { ...base, planNodeId: "n1" },
      null,
      "drill",
      "A drill has no plan: leave out planNodeId.",
    ],
  ] as const)("%s", (_name, draft, nodes, mode, expected) => {
    const problem = problemDraftProblem(draft, nodes, mode);
    if (expected === undefined) expect(problem).toBeUndefined();
    else expect(problem).toContain(expected);
  });
});

it("drops empty axes from a background that is not axes and a size from text, naming the size it dropped", () => {
  const axes = { xLabel: "t (s)", xMin: 0, xMax: 10 };
  const text = { id: "t", kind: "text" as const, label: "Hi", x: 0, y: 0 };
  const wide = { ...text, id: "u" };
  const tall = { ...text, id: "v" };
  const box = { id: "b", kind: "box" as const, x: 4, y: 4, w: 2, h: 1 };
  const draft = {
    mode: "compose" as const,
    statement: "Sketch it.",
    targets: ["p"],
    modelSolution: "A rise.",
    hints: ["h"],
    canvas: {
      background: "axes" as const,
      axes,
      elements: [{ ...text, w: 2, h: 1 }, { ...wide, w: 3 }, { ...tall, h: 2 }, box],
    },
  };
  const onAxes = problemAsMeant(draft);
  expect(onAxes.draft.canvas).toEqual({
    background: "axes",
    axes,
    elements: [text, wide, tall, box],
  });
  expect(onAxes.note).toContain('w and h from "t"');
  expect(onAxes.note).toContain('w from "u"');
  expect(onAxes.note).not.toContain('h from "u"');
  expect(onAxes.note).toContain('h from "v"');
  expect(onAxes.note).not.toContain('w from "v"');
  const grid = (fields: object) =>
    problemAsMeant({ ...draft, canvas: { background: "grid", elements: [box], ...fields } });
  expect(grid({ axes: {} })).toEqual({
    draft: { ...draft, canvas: { background: "grid", elements: [box] } },
    note: undefined,
  });
  // Axes with content on a grid are a mistake to repair, so they stay for the draft check to refuse.
  expect(problemDraftProblem(grid({ axes }).draft, null, "lesson")).toContain('background "axes"');
});

describe("solutionProblem", () => {
  const parts = { hasWorkspace: false, hasCanvas: false, partCount: 2 };
  const drawing = { ...parts, partCount: 0, hasCanvas: true };
  const canvasImage = {
    type: "image" as const,
    id: "pending-1",
    name: "drawing.png",
    mimeType: "image/png",
    sizeBytes: 10,
  };
  const match = { ...parts, partCount: 0, match: { optionCount: 3, itemCount: 2 } };
  it.each([
    ["needs text for one piece of work", { gaveUp: false }, { ...parts, partCount: 0 }, "Write"],
    ["takes one answered part", { gaveUp: false, answers: ["3", " "] }, parts, undefined],
    ["needs an answered part", { gaveUp: false, answers: [" ", ""] }, parts, "at least one"],
    // A text box's work cannot stand in for the fields the learner was shown.
    ["ignores text when there are parts", { gaveUp: false, text: "3" }, parts, "at least one"],
    ["needs an answer per part", { gaveUp: false, answers: ["3"] }, parts, "2 parts"],
    ["lets them give up with nothing", { gaveUp: true }, parts, undefined],
    ["takes a pick or don't know per item", { gaveUp: false, picks: [1, null] }, match, undefined],
    ["needs a pick per item", { gaveUp: false, picks: [1] }, match, "each item"],
    ["refuses a pick past the options", { gaveUp: false, picks: [1, 3] }, match, "not exist"],
    ["lets them give up on a match", { gaveUp: true }, match, undefined],
    ["needs the drawing", { gaveUp: false, text: "See above." }, drawing, "Draw"],
    ["takes a drawing without words", { gaveUp: false, canvasImage }, drawing, undefined],
    ["lets them give up without a drawing", { gaveUp: true }, drawing, undefined],
    [
      "refuses a drawing for a problem without a canvas",
      { gaveUp: false, text: "3", canvasImage },
      { ...parts, partCount: 0 },
      "no drawing",
    ],
  ] as const)("%s", (_name, input, problem, expected) => {
    const refusal = solutionProblem(input, { match: null, ...problem });
    if (expected === undefined) expect(refusal).toBeUndefined();
    else expect(refusal).toContain(expected);
  });
});

describe("formatSolutionMessage", () => {
  const problem = {
    id: "prob-1",
    mode: "discriminate" as const,
    statement: "Which graph is a valid plan?",
    parts: [],
    targets: [
      { name: "Edges", propositionId: "p-1" },
      { name: "cycles", propositionId: null },
    ],
    hintCount: 3,
    retestOf: "prob-0",
    planNodeId: null,
    workspace: null,
    match: null,
    canvas: null,
  };

  it("names the problem and carries the work and hints", () => {
    const text = formatSolutionMessage(
      problem,
      {
        text: "The second one.",
        gaveUp: false,
        submittedAt: "2026-11-04T00:00:00.000Z",
      },
      2,
    );
    expect(learningSolutionMessageProblemId(text)).toBe("prob-1");
    expect(learningAnswerMessageQuestionId(text)).toBeNull();
    expect(text).toContain("Problem (discriminate): Which graph is a valid plan?");
    expect(text).toContain("Targets: Edges (p-1); cycles");
    expect(text).toContain("Retest of: prob-0");
    expect(text).toContain("Their work: The second one.");
    expect(text).toContain("Hints used: 2 of 3");
    expect(text).toContain("pass failedTargets");
    const single = { ...problem, targets: [{ name: "Edges", propositionId: "p-1" }] };
    const work = { text: "One.", gaveUp: false, submittedAt: "2026-11-04T00:00:00.000Z" };
    expect(formatSolutionMessage(single, work, 0)).not.toContain("failedTargets");
  });

  it("names the practice folder and carries the check's output in a fence it cannot close", () => {
    const text = formatSolutionMessage(
      {
        ...problem,
        workspace: {
          folder: "practice/plans-1a2b3c4d",
          files: ["main.py", "test_main.py"],
          checkCommand: "python3 -m unittest",
        },
      },
      {
        gaveUp: false,
        check: { exitCode: 1, timedOut: false },
        submittedAt: "2026-11-04T00:00:00.000Z",
      },
      0,
      { check: { exitCode: 1, timedOut: false, output: "FAILED ```x```\n", truncated: true } },
    );
    expect(text).not.toContain("Their work:");
    expect(text).toContain(
      "Practice folder: practice/plans-1a2b3c4d/ (starter files: main.py, test_main.py)",
    );
    expect(text).toContain("Check `python3 -m unittest` exited with code 1. Output (cut to fit):");
    expect(text).toContain("````\nFAILED ```x```\n````");
  });

  it("says when they gave up", () => {
    const text = formatSolutionMessage(
      problem,
      { gaveUp: true, submittedAt: "2026-11-04T00:00:00.000Z" },
      0,
    );
    expect(text).toContain("They gave up without an attempt.");
    expect(text).not.toContain("failedTargets");
  });

  it("pairs each part with its answer and marks the ones left blank", () => {
    const parts = { ...problem, parts: ["Type of `a`", "Type of `theme.mode`"] };
    const submittedAt = "2026-11-04T00:00:00.000Z";
    const answered = formatSolutionMessage(
      parts,
      { answers: ["number,\nI think", ""], gaveUp: false, submittedAt },
      0,
    );
    expect(answered).toContain(
      "Their answer to each part:\n1. Type of `a`\n   Answer: number,\n   I think\n2. Type of `theme.mode`\n   Answer: (left blank)",
    );
    expect(answered).not.toContain("Their work:");
    const gaveUp = formatSolutionMessage(
      parts,
      { answers: ["number", ""], gaveUp: true, submittedAt },
      0,
    );
    expect(gaveUp).toContain(
      "They gave up. Their answers so far:\n1. Type of `a`\n   Answer: number",
    );
    expect(
      formatSolutionMessage(parts, { answers: ["", ""], gaveUp: true, submittedAt }, 0),
    ).toContain("They gave up without an attempt.");
  });
  it("says whether a picture of the drawing came with its summary, and what they wrote", () => {
    const drawn = {
      ...problem,
      canvas: {
        background: "blank" as const,
        elements: [],
        sketch: "practice/c-1/sketch.excalidraw",
      },
    };
    const drawing = '2 boxes\nAdded by the learner:\n- box "Cache"';
    const submittedAt = "2026-11-04T00:00:00.000Z";
    const picture = {
      type: "image" as const,
      id: "thread-1-a" as never,
      name: "drawing.png",
      mimeType: "image/png",
      sizeBytes: 4,
    };
    const text = formatSolutionMessage(
      drawn,
      { text: "Reads go through it.", drawing: picture, gaveUp: false, submittedAt },
      1,
      { drawing: { summary: drawing } },
    );
    expect(text).toContain(
      `Retest of: prob-0\nTheir drawing is attached as an image. The picture shows the layout; this summary, read from the drawing itself, gives its labels and connections:\n${drawing}\nWhat they wrote: Reads go through it.\nHints used: 1 of 3\nJudge its structure and labels against your model solution, not its neatness, then call conclude_problem.`,
    );
    expect(text).toContain("pass failedTargets");
    const tooLarge = "The drawing's file is over 1 MB, too large to summarise.";
    const cases = [
      [
        { drawing: picture, gaveUp: true },
        { summary: drawing },
        "They gave up. Their drawing so far is attached as an image. The picture shows the layout;",
      ],
      [
        { gaveUp: true },
        { summary: drawing },
        `They gave up. No picture of their drawing so far was sent. This summary, read from the drawing itself, gives its labels and connections, not where things are or what a freehand stroke shows:\n${drawing}`,
      ],
      [
        { drawing: picture, gaveUp: true },
        { tooLarge: true },
        `They gave up. Their drawing so far is attached as an image. ${tooLarge}`,
      ],
      [
        { gaveUp: true },
        { tooLarge: true },
        `They gave up. No picture of their drawing so far was sent. ${tooLarge}`,
      ],
      [{ gaveUp: true }, undefined, "They gave up without an attempt."],
      [{ text: "Cache", gaveUp: true }, undefined, "They gave up.\nWhat they wrote so far: Cache"],
    ] as const;
    for (const [attempt, summary, expected] of cases) {
      const message = formatSolutionMessage(drawn, { ...attempt, submittedAt }, 0, {
        drawing: summary,
      });
      expect(message).toContain(expected);
      expect(message.includes("pass failedTargets")).toBe(
        summary !== undefined || "text" in attempt,
      );
      // With neither a summary nor a picture there is no structure to judge.
      expect(message.includes("not its neatness, then call conclude_problem.")).toBe(
        summary !== undefined && (!("tooLarge" in summary) || "drawing" in attempt),
      );
    }
  });
});

describe("formatSolutionMessage for a match", () => {
  const problem = {
    id: "prob-2",
    mode: "recall" as const,
    statement: "Sort each item into management of or in the cloud.",
    parts: [],
    targets: [{ name: "Management of vs in the cloud", propositionId: "p-mgmt" }],
    hintCount: 1,
    retestOf: null,
    planNodeId: null,
    workspace: null,
    match: {
      options: ["In the cloud", "Of the cloud"],
      items: [
        { prompt: "Azure PowerShell", answer: 0 },
        { prompt: "An alert at 80% storage", answer: 1 },
        { prompt: "The Azure portal", answer: 0 },
      ],
    },
    canvas: null,
  };
  const submittedAt = "2026-12-01T00:00:00.000Z";

  it("gives each pick its grade and tells the tutor not to conclude", () => {
    const text = formatSolutionMessage(
      problem,
      { picks: [0, 0, null], gaveUp: false, submittedAt },
      1,
    );
    expect(learningSolutionMessageProblemId(text)).toBe("prob-2");
    expect(text).toContain(
      'The app graded their picks and concluded it: partial, 1 of 3 right.\n1. Azure PowerShell\n   Picked In the cloud: right.\n2. An alert at 80% storage\n   Picked In the cloud: wrong. Correct: Of the cloud.\n3. The Azure portal\n   Picked "I don\'t know". Correct: In the cloud.\nHints used: 1 of 1',
    );
    expect(text).toContain("Do not call conclude_problem");
    expect(text).toContain("one ask_question choice");
    expect(text).not.toContain("failedTargets");
  });

  it("closes a step only for an unaided match linked to the plan", () => {
    const attempt = { picks: [0, 1, 0], gaveUp: false, submittedAt };
    const warmup = formatSolutionMessage(problem, attempt, 0);
    expect(warmup).toContain("After a warm-up");
    expect(warmup).not.toContain("graph_record");
    expect(formatSolutionMessage({ ...problem, planNodeId: "cloud" }, attempt, 0)).toContain(
      "close this step",
    );
    expect(formatSolutionMessage(problem, attempt, 1)).toContain("fresh");
  });

  it("gives the answers after a give-up", () => {
    const text = formatSolutionMessage(problem, { gaveUp: true, submittedAt }, 0);
    expect(text).toContain("missing rule");
    expect(text).not.toContain("ask_question");
    expect(text).toContain(
      "They gave up, so the app concluded it: missed.\n1. Azure PowerShell\n   Correct: In the cloud.",
    );
  });
});

describe("applyOutlineOps", () => {
  const topic = (id: string, status: "todo" | "learned" = "todo") => ({ id, title: id, status });
  const ids = (topics: ReadonlyArray<{ readonly id: string }>) => topics.map((entry) => entry.id);
  const counter = () => {
    let next = 0;
    return () => `new-${++next}`;
  };

  it("places added and moved topics after the named one, first for null, last when unnamed", () => {
    const result = applyOutlineOps(
      [topic("a"), topic("b"), topic("c")],
      [
        { type: "add", title: "end" },
        { type: "add", title: "front", after: null },
        { type: "add", title: "mid", after: "a" },
        { type: "add", title: "mid2", after: "a" },
        { type: "move", topicId: "c", after: null },
        { type: "move", topicId: "a", after: "b" },
      ],
      counter(),
    );
    expect(ids(result.topics)).toEqual(["c", "new-2", "new-3", "new-4", "b", "a", "new-1"]);
    expect(result.topics.find((entry) => entry.id === "new-1")?.status).toBe("todo");
    expect(result.skipped).toEqual([]);
  });

  it("skips ops whose topic is gone and applies the rest", () => {
    const result = applyOutlineOps(
      [topic("a"), topic("b")],
      [
        { type: "remove", topicId: "a" },
        { type: "rename", topicId: "a", title: "A again" },
        { type: "move", topicId: "b", after: "a" },
        { type: "add", title: "x", after: "a" },
        { type: "setStatus", topicId: "b", status: "known" },
      ],
      counter(),
    );
    expect(result.topics).toEqual([{ id: "b", title: "b", status: "known" }]);
    expect(result.skipped).toHaveLength(3);
  });

  it("renames without touching status, and an empty summary clears it", () => {
    const result = applyOutlineOps(
      [{ ...topic("a", "learned"), summary: "old" }],
      [{ type: "rename", topicId: "a", title: "  Vectors  ", summary: "" }],
      counter(),
    );
    expect(result.topics).toEqual([{ id: "a", title: "Vectors", status: "learned" }]);
  });

  it("stops adding at the topic cap", () => {
    const full = Array.from({ length: 60 }, (_, index) => topic(`t${index}`));
    const result = applyOutlineOps(full, [{ type: "add", title: "one more" }], counter());
    expect(result.topics).toHaveLength(60);
    expect(result.skipped).toHaveLength(1);
  });
});

describe("session modes", () => {
  const learnTools = LEARNING_TOOL_NAMES;
  const lessonOnly = ["set_plan", "set_map"];

  it("lets a lesson use every learn tool", () => {
    for (const tool of learnTools) expect(sessionToolProblem("lesson", tool)).toBeUndefined();
  });

  it.each([
    ["drill", "rapid drill"],
    ["teachback", "teach-back"],
  ] as const)(
    "refuses in a %s only the tools that plan or change the notebook",
    (mode, purpose) => {
      for (const tool of learnTools) {
        const problem = sessionToolProblem(mode, tool);
        if (lessonOnly.includes(tool)) {
          expect(problem).toContain(purpose);
          expect(problem).toContain(`${tool} is not available`);
        } else expect(problem).toBeUndefined();
      }
      expect(sessionModeRefusedTools(mode)).toEqual(lessonOnly);
    },
  );

  it("says what a drill and a teach-back leave out, and what to do instead", () => {
    expect(sessionToolProblem("drill", "set_plan")).toBe(
      "This session is a rapid drill on ideas the learner already holds: it has no assessment or plan, and does not change the notebook's name, outline or learned topics, so set_plan is not available. Keep drilling with check questions and problems.",
    );
    expect(sessionToolProblem("teachback", "set_map")).toBe(
      "This session is a teach-back, where the learner explains ideas they already hold: it has no assessment or plan, and does not change the notebook's name, outline or learned topics, so set_map is not available. Check what they offer with quick choices. Never require a written explanation.",
    );
  });
});

describe("formatLessonState", () => {
  const threadId = ThreadId.make("thread-state");
  const at = (minute: number) => `2026-12-02T10:${String(minute).padStart(2, "0")}:00.000Z`;
  const question = (fields: Partial<LearningQuestionView>): LearningQuestionView => ({
    id: "q",
    threadId,
    purpose: "check",
    format: "choice",
    prompt: "Which is true?",
    options: ["A", "B"],
    allowMultiple: false,
    planNodeId: null,
    status: "open",
    createdAt: at(0),
    answer: null,
    reveal: null,
    ...fields,
  });
  const answer = (correct: boolean | null, minute: number) => ({
    selectedOptions: [0],
    dontKnow: false,
    correct,
    answeredAt: at(minute),
  });
  const problem = (fields: Partial<LearningProblemView>): LearningProblemView => ({
    id: "p",
    threadId,
    mode: "recall",
    statement: "Find the eigenvalues.",
    parts: [],
    targets: [],
    retestOf: null,
    planNodeId: null,
    status: "open",
    hints: [],
    hintCount: 2,
    hintsUsed: 0,
    createdAt: at(0),
    attempt: null,
    conclusion: null,
    modelSolution: null,
    workspace: null,
    match: null,
    canvas: null,
    ...fields,
  });
  const empty = {
    mode: "lesson" as const,
    phase: "measure" as const,
    plan: null,
    currentNodeId: null,
    questions: [],
    problems: [],
    assessment: null,
    ideas: [],
  };
  // What earlier cards committed, and the hints the learner saw, must never reach the tutor again.
  const secrets = ["COMMITTED", "EXPLAINED", "SOLUTION", "HINT"];
  const midLesson = {
    ...empty,
    phase: "teach" as const,
    plan: {
      nodes: [
        { id: "stretch", title: "Eigenvectors keep their direction", approach: "worked" as const },
        { id: "charpoly", title: "The characteristic polynomial", approach: "worked" as const },
        { id: "diag", title: "Diagonalising a matrix", approach: "problem" as const },
      ],
    },
    currentNodeId: "charpoly",
    questions: [
      question({
        id: "q1",
        purpose: "predict",
        planNodeId: "stretch",
        status: "answered",
        answer: answer(null, 1),
        createdAt: at(1),
      }),
      question({
        id: "q2",
        planNodeId: "stretch",
        status: "answered",
        answer: answer(true, 3),
        createdAt: at(2),
        reveal: { correctOptions: [0], modelAnswer: "COMMITTED", explanation: "EXPLAINED" },
      }),
      question({
        id: "q3",
        purpose: "predict",
        planNodeId: "charpoly",
        status: "answered",
        answer: answer(null, 5),
        createdAt: at(4),
      }),
    ],
    problems: [
      problem({
        id: "p1",
        planNodeId: "stretch",
        status: "concluded",
        targets: [{ name: "Eigenvector", propositionId: "prop-eigenvector" }],
        hints: ["HINT"],
        hintsUsed: 1,
        modelSolution: "SOLUTION",
        createdAt: at(2),
        conclusion: {
          outcome: "partial",
          verdict: "Took any vector a matrix scales to be an eigenvector of every matrix.",
          missType: "misconception",
          retest: false,
          concludedAt: at(3),
        },
      }),
    ],
    assessment: {
      goal: "Diagonalise 2x2 matrices",
      strands: [
        {
          name: "Linear maps",
          level: "partial" as const,
          misconceptions: "Thinks rotation matrices have real eigenvectors",
        },
      ],
      updatedAt: at(0),
    },
    ideas: [{ name: "An eigenvector keeps its direction" }, { name: "Eigenvalues scale" }],
  };

  it("says nothing for a lesson with nothing recorded, and what a drill refuses before it starts", () => {
    expect(formatLessonState(empty)).toBeUndefined();
    expect(formatLessonState({ ...empty, mode: "drill", phase: "teach" })).toBe(
      [
        "[Lesson state]",
        "The conversation before this point was compacted. This is where this session stands, from the app's record.",
        "Mode: drill. This mode refuses set_plan, set_map.",
      ].join("\n"),
    );
  });

  it("gives each plan node's mastery, misconceptions and ideas, and no answer", () => {
    const text = formatLessonState(midLesson);
    expect(text).toBe(
      [
        "[Lesson state]",
        "The conversation before this point was compacted. This is where this session stands, from the app's record.",
        "Mode: lesson.",
        "Plan:",
        '- stretch "Eigenvectors keep their direction": shaky, needs repair',
        '- charpoly "The characteristic polynomial": predicted, not checked yet (current)',
        '- diag "Diagonalising a matrix": not started',
        "Last application (partial): “Find the eigenvalues.”",
        "Recent misconceptions:",
        "- Linear maps: Thinks rotation matrices have real eigenvectors",
        "- Eigenvector: Took any vector a matrix scales to be an eigenvector of every matrix.",
        "Ideas recorded in this session: An eigenvector keeps its direction; Eigenvalues scale.",
      ].join("\n"),
    );
    for (const secret of secrets) expect(text).not.toContain(secret);

    const revised = formatLessonState({
      ...midLesson,
      plan: { ...midLesson.plan, since: at(6) },
    });
    expect(revised).toContain('stretch "Eigenvectors keep their direction": not started');
    expect(revised).toContain('charpoly "The characteristic polynomial": not started');
    // An answered recall question counts only toward its node's mastery: never its words or sketch.
    const sketched = formatLessonState({
      ...midLesson,
      questions: [
        ...midLesson.questions,
        question({
          id: "q4",
          format: "recall",
          options: [],
          planNodeId: "charpoly",
          status: "answered",
          createdAt: at(6),
          answer: {
            selectedOptions: [],
            text: "LEARNER WORDS",
            sketch: {
              type: "image",
              id: "SKETCH-ID",
              name: "sketch.png",
              mimeType: "image/png",
              sizeBytes: 1,
            },
            dontKnow: false,
            correct: null,
            answeredAt: at(7),
          },
        }),
      ],
    });
    expect(sketched).toBe(
      text!.replace(
        "predicted, not checked yet (current)",
        "answered, needs clean practice (current)",
      ),
    );
  });

  it("names an open question and holds back a second card, with no committed answer", () => {
    const text = formatLessonState({
      ...midLesson,
      questions: [
        ...midLesson.questions,
        question({ id: "q4", planNodeId: "charpoly", createdAt: at(6), prompt: "Which\nroots?" }),
      ],
    });
    expect(text).toContain(
      'Open card: check question q4 on charpoly, on the learner\'s screen now: "Which roots?"\nWhile it is open, pose no new exercise unless the learner asks to move on, and do not remind them of it. If it is wrong, pose a fixed one and say only what is right, never a word about the card or your slip.',
    );
    for (const secret of secrets) expect(text).not.toContain(secret);
  });

  it("names an open problem, and a handed-in one waiting for a verdict", () => {
    const text = formatLessonState({
      ...midLesson,
      problems: [
        ...midLesson.problems,
        problem({ id: "p2", planNodeId: "charpoly", status: "submitted", createdAt: at(6) }),
        problem({ id: "p3", createdAt: at(7), hints: ["HINT"], hintCount: 1 }),
      ],
    });
    expect(text).toContain(
      'Open card: problem p3, on the learner\'s screen now: "Find the eigenvalues."\nWhile it is open, pose no new exercise unless the learner asks to move on, and do not remind them of it. If it is wrong, pose a fixed one and say only what is right, never a word about the card or your slip.\nProblem p2 on charpoly was handed in and waits for your verdict with conclude_problem.',
    );
    for (const secret of secrets) expect(text).not.toContain(secret);
  });

  it("stays under its cap, dropping the oldest ideas and misconceptions, then later plan nodes, and says so", () => {
    const nodes = Array.from({ length: 40 }, (_, index) => ({
      id: `node-${index}`,
      title: `Step ${index} ${"of a long derivation ".repeat(8)}`,
    }));
    const text = formatLessonState({
      ...midLesson,
      plan: { nodes },
      currentNodeId: "node-39",
      ideas: Array.from({ length: 60 }, (_, index) => ({ name: `Idea number ${index}` })),
    })!;
    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(LESSON_STATE_MAX_BYTES);
    expect(text).toContain('- node-0 "Step 0');
    expect(text).toContain('- node-39 "Step 39');
    expect(text).toMatch(/- and \d+ more nodes/);
    expect(text).not.toContain("Idea number 0;");
    expect(text).not.toContain("Recent misconceptions");
  });

  it("counts its cap in bytes, so a record in a script of wide characters still fits", () => {
    const wide = "固有ベクトルは向きを保つ".repeat(3);
    const text = formatLessonState({
      ...midLesson,
      ideas: Array.from({ length: 60 }, (_, index) => ({ name: `${wide}${index}` })),
    })!;
    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(LESSON_STATE_MAX_BYTES);
    expect(text).toContain("earlier not shown)");
    expect(text).toContain("(current)");
    expect(text).toMatch(/固有ベクトルは向きを保つ.*59\.$/u);
  });

  it("never splits a character, clipping or capping", () => {
    const clipped = formatLessonState({
      ...midLesson,
      questions: [
        ...midLesson.questions,
        question({ id: "q4", createdAt: at(6), prompt: `${"x".repeat(298)}😀${"y".repeat(10)}` }),
      ],
    })!;
    expect(clipped).toContain(`"${"x".repeat(298)}😀…"`);
    expect(clipped.isWellFormed()).toBe(true);
    const capped = formatLessonState({
      ...midLesson,
      problems: Array.from({ length: 200 }, (_, index) =>
        problem({ id: `${"😀".repeat(20)}${index}`, status: "submitted", createdAt: at(8) }),
      ),
    })!;
    expect(Buffer.byteLength(capped, "utf8")).toBeLessThanOrEqual(LESSON_STATE_MAX_BYTES);
    expect(capped.isWellFormed()).toBe(true);
    expect(capped).not.toContain("\uFFFD");
    expect(capped).toMatch(/…$/u);
  });

  it("keeps the newest misconceptions, counting one that recurs as new", () => {
    const missed = (key: string, minute: number) =>
      problem({
        id: `p-${key}-${minute}`,
        status: "concluded",
        targets: [{ name: key.toUpperCase(), propositionId: `prop-${key}` }],
        createdAt: at(minute),
        conclusion: {
          outcome: "missed",
          verdict: `Mixed up ${key} at minute ${minute}.`,
          missType: "misconception",
          retest: false,
          concludedAt: at(minute),
        },
      });
    const text = formatLessonState({
      ...midLesson,
      assessment: null,
      problems: [..."abcdef"].map((key, index) => missed(key, index + 1)).concat(missed("a", 7)),
    })!;
    expect(text).toContain(
      [
        "Recent misconceptions:",
        "- C: Mixed up c at minute 3.",
        "- D: Mixed up d at minute 4.",
        "- E: Mixed up e at minute 5.",
        "- F: Mixed up f at minute 6.",
        "- A: Mixed up a at minute 7.",
      ].join("\n"),
    );
  });

  it("keeps an open review in place after compaction", () => {
    const text = formatLessonState({
      ...empty,
      questions: [question({ id: "c1", purpose: "check", status: "open" })],
    });
    expect(text).toContain("Open card");
    expect(text).not.toContain("start linked practice");
  });

  it("resumes an old placement without demanding another assessment", () => {
    const text = formatLessonState({
      ...empty,
      questions: [
        question({ id: "m1", purpose: "measure", status: "answered", answer: answer(true, 2) }),
      ],
    });
    expect(text).toContain("Teach the rule");
    expect(text).not.toContain("finish_measuring");
  });
});

describe("lab, faded, and critique problem validation", () => {
  const base = {
    mode: "compose" as const,
    statement: "Solve it.",
    targets: ["prop-1"],
    modelSolution: "Full solution.",
    hints: ["First nudge."],
  };

  it("validates lab, faded, and critique drafts and enforces single-format exclusivity", () => {
    expect(
      problemDraftProblem(
        {
          ...base,
          lab: { title: "Wave", html: "<style>body{height:100vh}</style>", height: 320 },
        },
        null,
        "lesson",
      ),
    ).toContain("viewport height");

    expect(
      problemDraftProblem(
        {
          ...base,
          faded: [
            { kind: "given", content: "Step 1" },
            { kind: "given", content: "Step 2" },
          ],
        },
        null,
        "lesson",
      ),
    ).toContain("at least one blank");

    expect(
      problemDraftProblem(
        {
          ...base,
          critique: {
            steps: [{ content: "A" }, { content: "B" }, { content: "C" }],
            flawedSteps: [0, 2],
          },
        },
        null,
        "lesson",
      ),
    ).toContain("allowMultiple");

    expect(
      problemDraftProblem(
        {
          ...base,
          lab: { title: "Wave", html: "<p>ok</p>", height: 320 },
          faded: [
            { kind: "given", content: "Step 1" },
            { kind: "blank", prompt: "Step 2" },
          ],
        },
        null,
        "lesson",
      ),
    ).toContain("one interaction format");

    expect(gradeCritique({ flawedSteps: [1, 2] }, [2, 1], false)).toBe(true);
    expect(gradeCritique({ flawedSteps: [1, 2] }, [1], false)).toBe(false);
    expect(gradeCritique({ flawedSteps: [1] }, [1], true)).toBe(false);
  });

  it("validates submissions for lab, faded, and critique problems", () => {
    expect(
      solutionProblem(
        { gaveUp: false },
        { hasWorkspace: false, hasCanvas: false, hasLab: true, partCount: 0, match: null },
      ),
    ).toContain("Interact with the lab");
    expect(
      solutionProblem(
        { gaveUp: false, fadedAnswers: ["  "] },
        { hasWorkspace: false, hasCanvas: false, fadedBlankCount: 1, partCount: 0, match: null },
      ),
    ).toContain("at least one blank");
    expect(
      solutionProblem(
        { gaveUp: false, critiqueSteps: [1], text: "" },
        {
          hasWorkspace: false,
          hasCanvas: false,
          critique: { stepCount: 3, allowMultiple: false },
          partCount: 0,
          match: null,
        },
      ),
    ).toBeUndefined();
  });
});

describe("sequencePaceLine", () => {
  const beat = (passed: boolean, attempts = 1, skipped?: true) => ({
    beatIndex: 0,
    passed,
    attempts,
    durationMs: 1_000,
    ...(skipped ? { skipped } : {}),
  });
  const clean = beat(true);
  const missed = beat(false, 2);
  const retried = beat(true, 2);

  it.each([
    ["too few tried beats to say", [clean, clean, beat(false, 0, true)], undefined],
    ["a clean streak", [missed, clean, clean, clean], "3 clean in a row: take a bigger step."],
    [
      "two misses in a row",
      [clean, clean, retried, missed],
      "2 missed in a row: repair one contrast",
    ],
    ["a rate below the aim", [clean, missed, clean, missed, clean], "Below the aim"],
  ])("%s", (_, results, advice) => {
    const line = sequencePaceLine(results);
    if (advice === undefined) expect(line).toBeUndefined();
    else expect(line).toContain(advice);
  });

  it("counts only the last ten first tries", () => {
    const line = sequencePaceLine([...Array(5).fill(missed), ...Array(10).fill(clean)]);
    expect(line).toContain("10 of the last 10 beats right on the first try");
  });
});

describe("draftMapTopics", () => {
  const current = [
    { id: "t-1", title: "Vectors", summary: "Their own note", status: "learned" as const },
  ];
  let next = 0;
  const newId = () => `t-new-${++next}`;

  it("keeps a kept topic's id, status and summary, and gives a new one a fresh id", () => {
    expect(
      draftMapTopics(current, [{ id: "t-1", title: " Vectors " }, { title: "Bases" }], newId),
    ).toEqual({
      topics: [
        { id: "t-1", title: "Vectors", summary: "Their own note", status: "learned" },
        { id: "t-new-1", title: "Bases", status: "todo" },
      ],
    });
  });

  it("keeps a topic resent by its title without an id, unless another topic names its id", () => {
    next = 0;
    expect(draftMapTopics(current, [{ title: "vectors" }, { title: "Bases" }], newId)).toEqual({
      topics: [
        { id: "t-1", title: "vectors", summary: "Their own note", status: "learned" },
        { id: "t-new-1", title: "Bases", status: "todo" },
      ],
    });
    expect(
      draftMapTopics(current, [{ title: "Vectors" }, { id: "t-1", title: "Arrows" }], newId),
    ).toEqual({
      topics: [
        { id: "t-new-2", title: "Vectors", status: "todo" },
        { id: "t-1", title: "Arrows", summary: "Their own note", status: "learned" },
      ],
    });
  });

  it.each([
    [[], "at least one topic"],
    [[{ title: "   " }], "needs a title"],
    [
      [
        { id: "t-1", title: "A" },
        { id: "t-1", title: "B" },
      ],
      "appears twice",
    ],
  ])("refuses %j", (drafts, problem) => {
    const drafted = draftMapTopics(current, drafts, newId);
    expect("problem" in drafted && drafted.problem).toContain(problem);
  });
});
