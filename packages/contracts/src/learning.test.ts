import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  calendarDaysBetween,
  isBlankStrandPhrase,
  isIndependentApplication,
  LearningCalendarDate,
  learningStrandLevel,
  planNodeMastery,
  type LearningProblemOutcome,
  type LearningProblemStatus,
  type LearningQuestionFormat,
  type LearningQuestionPurpose,
  type LearningQuestionStatus,
} from "./learning.ts";

describe("isBlankStrandPhrase", () => {
  it.each([
    [undefined, true],
    [" ", true],
    ["Not found", true],
    ["None observed.", true],
    ["Nothing yet", true],
    ["None of the members of a union are usable until narrowed", false],
    ["`T` stays generic", false],
    ["Narrowing with typeof", false],
  ] as const)("%j is blank: %s", (phrase, blank) => {
    expect(isBlankStrandPhrase(phrase)).toBe(blank);
  });
});

describe("learningStrandLevel", () => {
  it.each([
    [{ level: "new", solid: "Loops", breaksAt: "Recursion" }, "new"],
    [{ solid: "typeof and object literals", breaksAt: "Not found" }, "solid"],
    [{ solid: "Nothing yet", breaksAt: "Thought the result stays `T`" }, "new"],
    [{ solid: "Reading an interface", breaksAt: "Optional still has a type" }, "partial"],
  ] as const)("reads %j as %s", (strand, level) => {
    expect(learningStrandLevel({ name: "Strand", startFrom: "Anything", ...strand })).toBe(level);
  });
});

describe("planNodeMastery", () => {
  let clock = 0;
  const at = () => `2026-11-01T00:00:${String(clock++).padStart(2, "0")}.000Z`;
  const question = (
    purpose: LearningQuestionPurpose,
    format: LearningQuestionFormat,
    answer: { readonly correct?: boolean | null; readonly dontKnow?: boolean } | null,
    status: LearningQuestionStatus = answer === null ? "open" : "answered",
    planNodeId: string | null = "n",
  ) => ({
    kind: "question" as const,
    purpose,
    format,
    planNodeId,
    status,
    answer:
      answer === null
        ? null
        : {
            correct: answer.correct ?? (format === "choice" ? false : null),
            dontKnow: answer.dontKnow ?? false,
            answeredAt: at(),
          },
  });
  const problem = (
    outcome: LearningProblemOutcome | null,
    status: LearningProblemStatus = outcome === null ? "open" : "concluded",
    planNodeId: string | null = "n",
  ) => ({
    kind: "problem" as const,
    mode: "compose" as const,
    hintsUsed: 0,
    match: null,
    faded: null,
    attempt: { gaveUp: false },
    planNodeId,
    status,
    conclusion: outcome === null ? null : { outcome, concludedAt: at() },
  });
  const predict = (correct: boolean | null, dontKnow = false) =>
    question("predict", correct === null ? "recall" : "choice", { correct, dontKnow });
  const choice = (correct: boolean, dontKnow = false) =>
    question("check", "choice", { correct, dontKnow });
  const recall = (dontKnow: boolean) => question("check", "recall", { dontKnow });

  it("requires a plan link for a tap review to count as an application", () => {
    const warmup = {
      ...problem("solved", "concluded", null),
      mode: "recall" as const,
      match: { options: [], items: [] },
    };
    expect(isIndependentApplication(warmup)).toBe(false);
    expect(isIndependentApplication({ ...warmup, planNodeId: "n" })).toBe(true);
    expect(isIndependentApplication(problem("solved", "concluded", null))).toBe(true);
  });

  type Event =
    | ReturnType<typeof question>
    | (Parameters<typeof planNodeMastery>[1][number] & { kind: "problem" });
  it.each<readonly [string, string, () => ReadonlyArray<Event>]>([
    ["no activity", "ahead", () => []],
    ["an open question", "ahead", () => [question("check", "choice", null)]],
    ["a skipped question", "ahead", () => [question("check", "choice", null, "skipped")]],
    ["an open problem", "ahead", () => [problem(null)]],
    ["a submitted problem", "ahead", () => [problem(null, "submitted")]],
    ["a skipped problem", "ahead", () => [problem(null, "skipped")]],
    ["a right prediction", "started", () => [predict(true)]],
    ["a wrong prediction", "started", () => [predict(false)]],
    ["a prediction they did not know", "started", () => [predict(false, true)]],
    ["a recall prediction", "started", () => [predict(null)]],
    ["an answered recall check", "answered", () => [recall(false)]],
    ["a recall check they did not know", "shaky", () => [recall(true)]],
    ["a repaired recall check", "answered", () => [recall(true), recall(false)]],
    ["a correct choice check", "answered", () => [choice(true)]],
    ["two correct choice checks", "answered", () => [choice(true), choice(true)]],
    [
      "a right check, a wrong one, then a right one",
      "answered",
      () => [choice(true), choice(false), choice(true)],
    ],
    ["a wrong choice check", "shaky", () => [choice(false)]],
    ["a choice check they did not know", "shaky", () => [choice(false, true)]],
    ["a wrong choice check, then a recall check", "shaky", () => [choice(false), recall(false)]],
    ["a wrong choice check, then a right one", "answered", () => [choice(false), choice(true)]],
    ["a right choice check, then a recall check", "answered", () => [choice(true), recall(false)]],
    [
      "a right choice check, then a recall they did not know",
      "shaky",
      () => [choice(true), recall(true)],
    ],
    [
      "a right check, a recall they did not know, then a right check",
      "answered",
      () => [choice(true), recall(true), choice(true)],
    ],
    ["a solved application", "verified", () => [problem("solved")]],
    [
      "a correct critique tap",
      "verified",
      () => [{ ...problem("solved"), attempt: { gaveUp: false, critiqueCorrect: true } }],
    ],
    [
      "a critique of the wrong step",
      "answered",
      () => [
        {
          ...problem("solved"),
          attempt: { gaveUp: false, critiqueCorrect: false, text: "The basis changed." },
        },
      ],
    ],
    [
      "an explained critique",
      "verified",
      () => [
        {
          ...problem("solved"),
          attempt: { gaveUp: false, critiqueCorrect: true, text: "The basis changed." },
        },
      ],
    ],
    ["a hinted solve", "answered", () => [{ ...problem("solved"), hintsUsed: 1 }]],
    [
      "a solved match",
      "verified",
      () => [{ ...problem("solved"), match: { options: [], items: [] } }],
    ],
    ["a faded example", "verified", () => [{ ...problem("solved"), faded: { steps: [] } }]],
    ["a solved recall", "answered", () => [{ ...problem("solved"), mode: "recall" }]],
    ["a solved discrimination", "answered", () => [{ ...problem("solved"), mode: "discriminate" }]],
    ["a solve without a submission", "answered", () => [{ ...problem("solved"), attempt: null }]],
    [
      "giving up despite a solved verdict",
      "answered",
      () => [{ ...problem("solved"), attempt: { gaveUp: true } }],
    ],
    ["a right check after applying", "verified", () => [problem("solved"), choice(true)]],
    ["a miss after applying", "shaky", () => [problem("solved"), choice(false)]],
    [
      "a check after a later miss",
      "answered",
      () => [problem("solved"), choice(false), choice(true)],
    ],
    ["a partial problem", "shaky", () => [problem("partial")]],
    ["a missed problem", "shaky", () => [problem("missed")]],
    ["a partial problem, then a recall check", "shaky", () => [problem("partial"), recall(false)]],
    ["a missed problem, then a recall check", "shaky", () => [problem("missed"), recall(false)]],
    [
      "a partial problem, then a solved one",
      "verified",
      () => [problem("partial"), problem("solved")],
    ],
    [
      "a missed problem, then a solved one",
      "verified",
      () => [problem("missed"), problem("solved")],
    ],
    [
      "a right choice check, then a missed problem",
      "shaky",
      () => [choice(true), problem("missed")],
    ],
    ["a prediction, then a right check", "answered", () => [predict(false), choice(true)]],
    ["a problem on no plan node", "ahead", () => [problem("missed", "concluded", null)]],
  ])("%s is %s", (_name, expected, make) => {
    clock = 0;
    const events = make();
    const mastery = planNodeMastery(
      events.flatMap((event) => (event.kind === "question" ? [event] : [])),
      events.flatMap((event) => (event.kind === "problem" ? [event] : [])),
    );
    expect(mastery.get("n") ?? "ahead").toBe(expected);
  });

  it("orders questions and problems by when they were answered", () => {
    clock = 0;
    const earlierPrediction = predict(true);
    const early = choice(true);
    const missed = problem("missed");
    const late = choice(true);
    expect(planNodeMastery([earlierPrediction], [], early.answer!.answeredAt).has("n")).toBe(false);
    expect(planNodeMastery([early], [missed]).get("n")).toBe("shaky");
    expect(planNodeMastery([late], [missed]).get("n")).toBe("answered");
    // Work from before the plan began, such as an earlier topic's plan reusing the id, is left out.
    const applied = problem("solved");
    const later = choice(true);
    expect(planNodeMastery([later], [applied]).get("n")).toBe("verified");
    expect(planNodeMastery([later], [applied], later.answer!.answeredAt).get("n")).toBe("answered");
  });

  it("verifies a complete clean sequence, in answer order and only on its own step", () => {
    clock = 0;
    const earlier = choice(false);
    const results = [0, 1, 2].map((beatIndex) => ({
      beatIndex,
      passed: true,
      attempts: 1,
      durationMs: 900,
    }));
    const sequence = {
      planNodeId: "n",
      status: "completed" as const,
      completedAt: at(),
      pausedAtBeat: null,
      beats: results.map(() => ({ kind: "choice" as const })),
      results,
    };
    const late = choice(false);
    const state = (changes: Partial<NonNullable<Parameters<typeof planNodeMastery>[3]>[number]>) =>
      planNodeMastery([], [], undefined, [{ ...sequence, ...changes }]).get("n");
    expect(planNodeMastery([earlier], [], undefined, [sequence]).get("n")).toBe("verified");
    expect(planNodeMastery([late], [], undefined, [sequence]).get("n")).toBe("shaky");
    expect(planNodeMastery([], [], late.answer!.answeredAt, [sequence]).has("n")).toBe(false);
    expect(state({ planNodeId: null })).toBeUndefined();
    expect(state({ status: "paused", pausedAtBeat: 1, results: results.slice(0, 1) })).not.toBe(
      "verified",
    );
    expect(state({ beats: sequence.beats.slice(0, 2), results: results.slice(0, 2) })).not.toBe(
      "verified",
    );
    expect(state({ beats: [...sequence.beats.slice(0, 2), { kind: "predict" }] })).not.toBe(
      "verified",
    );
    expect(state({ status: "skipped" })).toBeUndefined();
    expect(state({ results: results.slice(0, 2) })).not.toBe("verified");
    for (const change of [
      { passed: false },
      { attempts: 2 },
      { attempts: 0 },
      { skipped: true },
      { beatIndex: 0 },
    ]) {
      expect(state({ results: [...results.slice(0, 2), { ...results[2]!, ...change }] })).not.toBe(
        "verified",
      );
    }
  });

  it("keeps each plan node apart", () => {
    clock = 0;
    const mastery = planNodeMastery(
      [question("check", "choice", { correct: true }, "answered", "a")],
      [problem("missed", "concluded", "b")],
    );
    expect([mastery.get("a"), mastery.get("b"), mastery.get("c")]).toEqual([
      "answered",
      "shaky",
      undefined,
    ]);
  });
});

const isCalendarDate = Schema.is(LearningCalendarDate);

describe("LearningCalendarDate", () => {
  it.each([
    ["2026-12-18", true],
    ["2028-02-29", true],
    ["2026-02-29", false],
    ["2100-02-29", false],
    ["2026-04-31", false],
    ["2026-13-01", false],
    ["2026-12-00", false],
    ["2026-12-18T00:00:00Z", false],
  ])("accepts %s: %s", (value, valid) => {
    expect(isCalendarDate(value)).toBe(valid);
  });
});

describe("calendarDaysBetween", () => {
  it.each([
    ["2026-12-01", "2026-12-18", 17],
    ["2026-12-18", "2026-12-18", 0],
    ["2026-12-19", "2026-12-18", -1],
    ["2026-12-31", "2027-01-01", 1],
    ["2028-02-28", "2028-03-01", 2],
    ["2100-02-28", "2100-03-01", 1],
    ["1999-12-31", "2000-03-01", 61],
  ])("from %s to %s is %i", (from, to, days) => {
    expect(calendarDaysBetween(from, to)).toBe(days);
  });
});
