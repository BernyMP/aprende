import { ThreadId, type LearningOutlineTopic } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import { mapSteps, pathPlaceLabel, sessionPath, topicPlace } from "./lessonMap.logic";

const topic = (id: string, status: LearningOutlineTopic["status"] = "todo") => ({
  id,
  title: id,
  status,
});
const review = (topicId: string, due: number, fading: number) => ({
  topicId,
  propositions: 2,
  due,
  fading,
  untested: 0,
});

const check = (planNodeId: string, correct: boolean, answeredAt: string) => ({
  purpose: "check" as const,
  format: "choice" as const,
  planNodeId,
  status: "answered" as const,
  answer: { correct, dontKnow: false, answeredAt },
});

describe("sessionPath", () => {
  const notebook = {
    outline: {
      topics: [
        topic("Pitch", "learned"),
        topic("Rhythm"),
        topic("Clefs"),
        topic("Rusty", "learned"),
        topic("Later"),
      ],
    },
    lessons: [{ threadId: ThreadId.make("t"), topicId: "Rhythm" }],
    topicReviews: [review("Rusty", 1, 0)],
  };
  const session = (nodes: ReadonlyArray<string>, currentNodeId: string) => ({
    plan: { nodes: nodes.map((id) => ({ id, title: id })), edges: [], version: 1, updatedAt: "" },
    questions: [check("Pitch", true, "2026-12-14T10:00:00.000Z")],
    problems: [],
    currentNodeId,
    topic: topic("Rhythm"),
  });

  it("lists every idea once: topics, the current one opened into steps no topic already names", () => {
    const path = sessionPath(
      session(["Pitch", "Counting beats", "Note lengths", "clefs "], "Note lengths") as never,
      notebook as never,
    );
    expect(path.topics.map((entry) => [entry.id, entry.state, entry.next])).toEqual([
      // One right answer this session outranks the record's "learned": growing, not solid.
      ["Pitch", "growing", false],
      ["Rhythm", "met", false],
      ["Clefs", "new", true],
      ["Rusty", "fading", false],
      ["Later", "new", false],
    ]);
    expect(path.topics.map((entry) => entry.steps.map((step) => step.title))).toEqual([
      [],
      ["Counting beats", "Note lengths"],
      [],
      [],
      [],
    ]);
    expect(path.steps).toEqual([]);
    expect(path.here).toMatchObject({ kind: "step", index: 1, step: { title: "Note lengths" } });
    expect(path.place && pathPlaceLabel(path.place)).toBe("Topic 2 of 5");
    expect(path.place).toEqual(topicPlace(notebook.outline.topics, "Rhythm"));
  });

  it("puts the learner on the topic when the step they are on is that topic", () => {
    const path = sessionPath(session(["Pitch", "Rhythm"], "Rhythm") as never, notebook as never);
    expect(path.topics[1]!.steps).toEqual([]);
    expect(path.here).toMatchObject({ kind: "topic", topic: { id: "Rhythm" } });
  });

  it("counts steps for a goal with no topics yet", () => {
    const path = sessionPath(session(["A", "B", "C"], "B") as never, null);
    expect(path.topics).toEqual([]);
    expect(path.steps.map((step) => step.title)).toEqual(["A", "B", "C"]);
    expect(path.place && pathPlaceLabel(path.place)).toBe("Step 2 of 3");
  });
});

describe("mapSteps", () => {
  it("orders steps after their prerequisites and keeps the tutor's order otherwise", () => {
    const steps = mapSteps(
      {
        nodes: [
          { id: "c", title: "C" },
          { id: "a", title: "A" },
          { id: "b", title: "B" },
          { id: "loop", title: "Loop" },
        ],
        edges: [
          { from: "a", to: "c" },
          { from: "b", to: "c" },
          { from: "loop", to: "loop" },
          { from: "gone", to: "a" },
        ],
      },
      new Map([
        ["a", "verified"],
        ["b", "shaky"],
        ["loop", "answered"],
      ]),
      "b",
    );
    expect(steps.map((step) => [step.id, step.state, step.current])).toEqual([
      ["a", "solid", false],
      ["b", "repair", true],
      ["c", "new", false],
      ["loop", "growing", false],
    ]);
  });
});
