import { ThreadId, type LearningOutlineTopic } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import { mapSteps, mapTopics } from "./lessonMap.logic";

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

describe("mapTopics", () => {
  it("derives each topic's place on the path from status, lessons and reviews", () => {
    const states = mapTopics({
      topics: [
        topic("done", "learned"),
        topic("rusty", "learned"),
        topic("claimed", "known"),
        topic("started"),
        topic("next"),
        topic("later"),
        topic("open"),
      ],
      lessons: [{ threadId: ThreadId.make("t"), topicId: "started" }],
      topicReviews: [review("done", 0, 0), review("rusty", 1, 0)],
      currentTopicId: "open",
    }).map((entry) => [entry.id, entry.state, entry.current]);
    expect(states).toEqual([
      ["done", "solid", false],
      ["rusty", "fading", false],
      ["claimed", "solid", false],
      ["started", "learning", false],
      ["next", "ready", false],
      ["later", "ahead", false],
      ["open", "learning", true],
    ]);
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
