import {
  ThreadId,
  type LearningProblemView,
  type LearningQuestionView,
  type LearningThreadState,
} from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import { cardTitle, waitingCard, wrapUpFacts } from "./lesson.logic";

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

describe("wrapUpFacts", () => {
  it("counts what the lesson recorded, and nothing it did not grade", () => {
    const facts = wrapUpFacts(
      lesson({
        questions: [
          question("answered", { correct: true }),
          question("answered", { correct: false }),
          question("answered", { correct: false, dontKnow: true }),
          question("answered", { format: "recall" }),
          question("answered", { format: "recall", dontKnow: true }),
          question("answered", { purpose: "predict", correct: false }),
          question("answered", { purpose: "measure", correct: true }),
          question("skipped", {}),
        ],
        problems: [
          problem("concluded", "solved"),
          problem("concluded", "solved"),
          problem("concluded", "partial"),
          problem("concluded", "missed"),
          problem("skipped"),
        ],
        ideas: [
          idea("Span", "2026-12-09T00:00:00.000Z"),
          idea("Basis", "2026-12-04T00:00:00.000Z"),
          idea("Rank", "2026-12-06T00:00:00.000Z"),
        ],
      }),
    );
    expect(facts).toMatchObject({
      topicTitle: "Spans",
      checks: { correct: 1, missed: 2 },
      recalled: { answered: 1, dontKnow: 1 },
      problems: { solved: 2, partial: 1, missed: 1 },
      nextReview: { dueAt: "2026-12-04T00:00:00.000Z" },
      today: { solid: 4, repair: 5 },
      minutes: null,
    });
    expect(facts?.ideas.map((entry) => entry.name)).toEqual(["Span", "Basis", "Rank"]);
  });

  const solved = [problem("concluded", "solved")];
  it.each([
    [
      "the topic is still to do",
      { problems: solved, topic: { id: "t-1", title: "Spans", status: "todo" } },
    ],
    ["the lesson has no topic", { problems: solved, topic: null }],
    ["a card waits", { problems: [...solved, problem("open")] }],
    [
      "it recorded nothing",
      {
        questions: [question("answered", { purpose: "measure" })],
        problems: [problem("skipped")],
      },
    ],
  ] satisfies ReadonlyArray<readonly [string, Partial<LearningThreadState>]>)(
    "shows nothing when %s",
    (_, patch) => {
      expect(wrapUpFacts(lesson(patch))).toBeNull();
    },
  );

  it("counts a planned lesson's steps and how long it took", () => {
    const facts = wrapUpFacts(
      lesson({
        plan: {
          nodes: [
            { id: "a", title: "A" },
            { id: "b", title: "B" },
            { id: "c", title: "C" },
          ],
          edges: [],
          version: 1,
          updatedAt: at,
        },
        questions: [
          question("answered", { planNodeId: "a", correct: true }),
          {
            ...question("answered", { planNodeId: "b", correct: false }),
            answer: {
              selectedOptions: [],
              dontKnow: false,
              correct: false,
              answeredAt: "2026-12-01T10:11:00.000Z",
            },
          },
        ],
      }),
    );
    expect([facts?.today, facts?.minutes]).toEqual([{ solid: 1, repair: 1 }, 15]);
  });

  it("comes back with the earliest review, due ones first", () => {
    expect(
      wrapUpFacts(
        lesson({
          ideas: [
            idea("Span", "2026-12-09T00:00:00.000Z"),
            idea("Basis", "2026-11-30T00:00:00.000Z", true),
          ],
        }),
      )?.nextReview,
    ).toEqual({ id: "Basis", name: "Basis", dueAt: "2026-11-30T00:00:00.000Z", due: true });
  });
});
