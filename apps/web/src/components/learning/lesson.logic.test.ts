import {
  ThreadId,
  type LearningProblemView,
  type LearningQuestionView,
  type LearningThreadState,
} from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  applicationTitle,
  briefTutorText,
  cardTitle,
  latestApplication,
  latestLessonResult,
  lessonPreview,
  readableArithmetic,
  nextReview,
  takeawayText,
  waitingCard,
} from "./lesson.logic";

it("previews a question after a worked table without showing its Markdown", () => {
  expect(
    lessonPreview("A quarter.\n\n|a|b|\n|--|--|\n|10|10|\n\nWhich **coupon** saves more?"),
  ).toBe("Which coupon saves more?");
  expect(lessonPreview("The backpack is $40. What if it is $80?")).toBe(
    "The backpack is $40. What if it is $80?",
  );
});

it("makes simple arithmetic readable while preserving prices, code and complex formulas", () => {
  expect(readableArithmetic("Your $60 \\div 4 = 15$ explains it.")).toBe(
    "Your 60 ÷ 4 = 15 explains it.",
  );
  expect(readableArithmetic("$10 \\times 2 = 20$ vs $5 \\times 3 = 15$")).toBe(
    "10 × 2 = 20 vs 5 × 3 = 15",
  );
  expect(readableArithmetic("$\\$80 \\div 4 = \\$20$ saved. $\\$20 - \\$15 = \\$5$.")).toBe(
    "$80 ÷ 4 = $20 saved. $20 - $15 = $5.",
  );
  expect(readableArithmetic("Since $24 - 21 = 3$, you packed three extra.")).toBe(
    "Since 24 - 21 = 3, you packed three extra.",
  );
  expect(readableArithmetic("$9-7=2$ minutes")).toBe("9-7=2 minutes");
  for (const text of [
    "$40 or $12",
    "$5 - $10",
    "$20.50, $10.25",
    "$14 + $12 = $26",
    "$$4 \\times 3$$",
    "\\$12 and \\$20",
    "$\\frac{a}{b}$",
    "\x60$4 \\div 2$\x60",
  ])
    expect(readableArithmetic(text)).toBe(text);
});

const threadId = ThreadId.make("thread-1");
const at = "2026-12-01T10:00:00.000Z";

const question = (
  status: LearningQuestionView["status"],
  shape: Partial<LearningQuestionView> & { readonly correct?: boolean | null; dontKnow?: boolean },
): LearningQuestionView => ({
  id: "q",
  threadId,
  purpose: "check",
  format: "choice",
  prompt: "Which?",
  options: ["A", "B"],
  allowMultiple: false,
  planNodeId: null,
  status,
  createdAt: at,
  answer:
    status === "answered"
      ? {
          selectedOptions: [],
          dontKnow: shape.dontKnow ?? false,
          correct: shape.correct ?? null,
          answeredAt: at,
        }
      : null,
  reveal: null,
  ...shape,
});

const problem = (
  status: LearningProblemView["status"],
  outcome?: "solved" | "partial" | "missed",
): LearningProblemView => ({
  id: "p",
  threadId,
  mode: "recall",
  statement: "Work it.",
  parts: [],
  targets: [],
  retestOf: null,
  planNodeId: null,
  status,
  hints: [],
  hintCount: 0,
  hintsUsed: 0,
  createdAt: at,
  attempt: null,
  conclusion:
    outcome === undefined ? null : { outcome, verdict: "", retest: false, concludedAt: at },
  modelSolution: null,
  workspace: null,
  match: null,
  canvas: null,
});

const lesson = (patch: Partial<LearningThreadState>): LearningThreadState => ({
  threadId,
  phase: "teach",
  questions: [],
  problems: [],
  assessment: null,
  plan: null,
  currentNodeId: null,
  topic: { id: "t-1", title: "Spans", status: "learned" },
  proposals: [],
  ideas: [],
  ...patch,
});

const idea = (name: string, dueAt: string, due = false) => ({ id: name, name, dueAt, due });

describe("waitingCard", () => {
  it.each([
    [[], [], null],
    [[question("answered", { correct: true })], [problem("concluded", "solved")], null],
    [[question("open", {})], [], "question"],
    [[question("skipped", {})], [problem("open")], "problem"],
    [[], [problem("submitted")], null],
  ] as const)("%#", (questions, problems, expected) => {
    expect(waitingCard({ questions, problems })).toBe(expected);
  });
});

describe("cardTitle", () => {
  it.each([
    ["Window functions opening", "Window functions"],
    ["Opening: How vaccines prepare the body", "How vaccines prepare the body"],
    ["SQL joins - opening check", "SQL joins"],
    ["Rates warm-up", "Rates"],
    ["Rates \u2014 opening hook", "Rates"],
    // The word as part of the subject stays.
    ["Opening a bank account", "Opening a bank account"],
    ["Chess opening principles", "Chess opening principles"],
    ["Opening", "Opening"],
  ])("shows %s as %s", (title, shown) => {
    expect(cardTitle(title)).toBe(shown);
  });
});

describe("a skill the learner used independently", () => {
  const applied = {
    ...problem("concluded", "solved"),
    mode: "compose",
    planNodeId: "a",
    statement: "How many of the 60 seats should you reserve?",
    attempt: { text: "A quarter of 60 is 15.", gaveUp: false, submittedAt: at },
    conclusion: {
      outcome: "solved",
      verdict: "You found the right whole.",
      retest: false,
      concludedAt: at,
    },
    modelSolution: "Tutor solution",
  } as const;
  it("keeps a warm-up out of the lesson wrap-up", () => {
    const match = { ...applied, mode: "discriminate" as const, match: { options: [], items: [] } };
    expect(latestApplication(lesson({ problems: [{ ...match, planNodeId: null }] }))).toBeNull();
    expect(latestApplication(lesson({ problems: [match] }))).toBe(match);
  });

  it("shows the specific action, even without a map or on a session linked ahead", () => {
    const state = lesson({
      topic: { id: "next", title: "Percent change", status: "todo" },
      plan: {
        nodes: [{ id: "a", title: "Find one quarter" }],
        edges: [],
        version: 1,
        updatedAt: at,
      },
      problems: [applied],
    });
    expect(latestApplication(state)).toBe(applied);
    expect(latestApplication({ ...state, topic: null })).toBe(applied);
    expect(applicationTitle(state, applied)).toBe("Find one quarter");
    expect(
      applicationTitle(state, {
        ...applied,
        retestOf: "packing",
        targets: [{ name: "Compare a percentage with a fixed amount", propositionId: "quarter" }],
      }),
    ).toBe("Compare a percentage with a fixed amount");
    const text = takeawayText({
      title: "Find one quarter",
      application: applied,
      cue: "Check the whole.",
    });
    expect(text).toContain("My answer\nA quarter of 60 is 15.");
    expect(text).toContain("Check the whole.");
    expect(text).not.toContain("Tutor solution");
  });

  it("keeps a filled number with the calculation it completed", () => {
    const text = takeawayText({
      title: "Convert dollars to cents",
      cue: null,
      application: {
        ...applied,
        statement: "What is $2.35 in cents?",
        attempt: { fadedAnswers: ["200", "235"], gaveUp: false, submittedAt: at },
        faded: {
          steps: [
            { kind: "given", content: "$2.35 is two dollars plus 35 cents." },
            { kind: "blank", prompt: "2 × 100 = ___¢", expected: "200" },
            { kind: "blank", prompt: "Total in cents?", expected: "235" },
          ],
        },
      },
    });
    expect(text).toContain("2 × 100 = 200¢");
    expect(text).toContain("Total in cents? · 235");
  });

  it("copies a flagged mistake as a flaw with the correction, never as a standalone answer", () => {
    const text = takeawayText({
      title: "Read a bus time",
      cue: null,
      application: {
        ...applied,
        statement: "Which step is wrong?",
        attempt: { critiqueSteps: [1], critiqueCorrect: true, gaveUp: false, submittedAt: at },
        critique: {
          allowMultiple: false,
          steps: [{ content: "Subtract twelve from 19." }, { content: "Write 7:06 AM." }],
          flawedSteps: [1],
          pickedCorrect: true,
        },
        modelSolution: "The bus leaves at 7:06 PM.",
      },
    });
    expect(text).toContain("Flawed step 2 · Write 7:06 AM.");
    expect(text).toContain("The bus leaves at 7:06 PM.");
    expect(text).not.toContain("My answer");
  });

  it.each([
    ["a choice", { questions: [question("answered", { correct: true })] }],
    ["a recall with no grade", { questions: [question("answered", { format: "recall" })] }],
    ["a solved recall", { problems: [problem("concluded", "solved")] }],
    ["a hint", { problems: [{ ...applied, hintsUsed: 1 }] }],
    ["an unfinished attempt", { problems: [applied, problem("submitted")] }],
    ["a later miss", { problems: [applied, problem("concluded", "missed")] }],
    ["a new question", { problems: [applied], questions: [question("open", {})] }],
    [
      "a later check",
      {
        problems: [applied],
        questions: [
          question("answered", {
            answer: {
              selectedOptions: [0],
              correct: false,
              dontKnow: false,
              answeredAt: "2026-12-01T10:11:00.000Z",
            },
          }),
        ],
      },
    ],
    ["no work", {}],
  ] satisfies ReadonlyArray<readonly [string, Partial<LearningThreadState>]>)(
    "does not claim independent use after %s even on a completed topic",
    (_, patch) => expect(latestApplication(lesson(patch))).toBeNull(),
  );

  it("keeps an earlier correction only for its own open retry", () => {
    const first = {
      ...applied,
      conclusion: { ...applied.conclusion, outcome: "partial", retest: true },
    } as const;
    const retry = { ...problem("open"), id: "second", retestOf: first.id };
    const linked = lesson({ problems: [first, retry] });
    expect(latestLessonResult(linked)).toMatchObject({ problem: first, retry: true });
    expect(latestApplication(linked)).toBeNull();
    expect(
      latestLessonResult(lesson({ problems: [first, { ...retry, retestOf: null }] })),
    ).toBeNull();
    expect(
      latestLessonResult(lesson({ problems: [first, { ...retry, retestOf: "older" }] })),
    ).toBeNull();
    expect(
      latestLessonResult(lesson({ problems: [first, { ...retry, status: "submitted" }] })),
    ).toBeNull();
    expect(
      latestLessonResult(lesson({ problems: [first], questions: [question("open", {})] })),
    ).toBeNull();
    expect(
      latestLessonResult(
        lesson({
          problems: [first],
          plan: {
            nodes: [],
            edges: [],
            version: 1,
            updatedAt: at,
            since: "2026-12-01T11:00:00.000Z",
          },
        }),
      ),
    ).toBeNull();
    expect(
      latestLessonResult(
        lesson({ problems: [first, { ...applied, id: retry.id, retestOf: first.id }] }),
      )?.application?.id,
    ).toBe(retry.id);
  });

  it("shows the earliest review, due ones first", () => {
    const due = idea("Basis", "2026-12-04T00:00:00.000Z", true);
    expect(nextReview([idea("Rank", at), due])).toBe(due);
    expect(nextReview([])).toBeNull();
  });
});

describe("briefTutorText", () => {
  it("shares the word and line budget across assistant messages in a turn", () => {
    const intro = briefTutorText("first\n\nsecond");
    expect(intro.text).toBe("first\n\nsecond");
    expect(briefTutorText("first\n\nsecond\nthird\nfourth").text).toBe("first\n\nsecond\nthird…");
    expect(briefTutorText("first\n\nsecond third", { words: 2, lines: 3 }).text).toBe(
      "first\n\nsecond…",
    );
    expect(intro.remaining).toEqual({ words: 48, lines: 1 });
    const rest = briefTutorText("third\nfourth", intro.remaining);
    expect(rest.text).toBe("third…");
    expect(rest.clipped).toBe(true);
    const long = briefTutorText("tap ".repeat(51));
    expect(long.text.split(/\s+/)).toHaveLength(50);
    expect(long.clipped).toBe(true);
    expect(briefTutorText("tap ".repeat(50)).clipped).toBe(false);
  });
});
