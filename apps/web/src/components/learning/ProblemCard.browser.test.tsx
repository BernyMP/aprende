import { EnvironmentId, ThreadId, type LearningProblemView } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  command: undefined as undefined | ((call: { readonly input: unknown }) => Promise<unknown>),
}));
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => (call: { readonly input: unknown }) => state.command!(call)) as never,
}));

import { ProblemCard } from "./ProblemCard";

function setup() {
  const command = vi.fn(async (_call: { readonly input: unknown }) => ({ _tag: "Success" }));
  state.command = command;
  return { command };
}

const problem: LearningProblemView = {
  id: "prob-sort",
  threadId: ThreadId.make("thread-1"),
  mode: "recall",
  statement: "Sort each item into management of or in the cloud.",
  parts: [],
  targets: [{ name: "Management of vs in the cloud", propositionId: "p-mgmt" }],
  retestOf: null,
  planNodeId: null,
  status: "open",
  hints: [],
  hintCount: 1,
  hintsUsed: 0,
  createdAt: "2026-12-01T00:00:00.000Z",
  attempt: null,
  conclusion: null,
  modelSolution: null,
  workspace: null,
  match: {
    options: ["In the cloud", "Of the cloud"],
    items: [
      { prompt: "Azure PowerShell", answer: null, correct: null },
      { prompt: "An alert at 80% storage", answer: null, correct: null },
    ],
  },
};

it("submits a match only once every item has a pick or I don't know", async () => {
  const { command } = setup();
  await using screen = await render(
    <ProblemCard
      problem={problem}
      threadRef={{ environmentId: EnvironmentId.make("environment"), threadId: problem.threadId }}
      markdownCwd={undefined}
      onNextProblem={undefined}
    />,
  );
  const submit = screen.getByRole("button", { name: "Submit" });
  const first = page.getByRole("group", { name: /Azure PowerShell/ });
  const second = page.getByRole("group", { name: /An alert at 80% storage/ });

  await first.getByRole("button", { name: "In the cloud" }).click();
  await expect.element(submit).toBeDisabled();
  // Two picks in one tick both land.
  for (const pick of [
    first.getByRole("button", { name: "Of the cloud" }),
    second.getByRole("button", { name: "I don't know" }),
  ])
    (pick.element() as HTMLElement).click();
  await expect
    .element(first.getByRole("button", { name: "Of the cloud" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(submit).toBeEnabled();
  await first.getByRole("button", { name: "In the cloud" }).click();
  await userEvent.click(submit);

  expect(command).toHaveBeenCalledWith(
    expect.objectContaining({
      input: { threadId: problem.threadId, problemId: problem.id, gaveUp: false, picks: [0, null] },
    }),
  );
});
