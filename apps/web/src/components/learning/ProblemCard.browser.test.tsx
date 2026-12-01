import "~/index.css";

import { EnvironmentId, ThreadId, type LearningProblemView } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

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

// The card shows the answer grid when it is wide enough, and one item at a time when not.
const renderCard = (width: number) => {
  const container = document.createElement("div");
  container.style.width = `${width}px`;
  return render(
    <ProblemCard
      problem={problem}
      threadRef={{ environmentId: EnvironmentId.make("environment"), threadId: problem.threadId }}
      markdownCwd={undefined}
      onNextProblem={undefined}
    />,
    { container },
  );
};

const submitted = (picks: ReadonlyArray<number | null>) =>
  expect.objectContaining({
    input: { threadId: problem.threadId, problemId: problem.id, gaveUp: false, picks },
  });

it("submits the grid only once every item has a pick or I don't know", async () => {
  const { command } = setup();
  await using screen = await renderCard(720);
  const submit = screen.getByRole("button", { name: "Submit" });
  const first = screen.getByRole("radiogroup", { name: "Azure PowerShell" });
  const second = screen.getByRole("radiogroup", { name: "An alert at 80% storage" });

  await first.getByRole("radio", { name: "In the cloud" }).click();
  await expect.element(submit).toBeDisabled();
  await expect.element(screen.getByText("Answer 1 more to submit")).toBeVisible();
  // Two picks in one tick both land.
  for (const pick of [
    first.getByRole("radio", { name: "Of the cloud" }),
    second.getByRole("radio", { name: "I don't know" }),
  ])
    (pick.element() as HTMLElement).click();
  await expect
    .element(first.getByRole("radio", { name: "Of the cloud" }))
    .toHaveAttribute("aria-checked", "true");
  await expect.element(submit).toBeEnabled();
  await first.getByRole("radio", { name: "In the cloud" }).click();
  await userEvent.click(submit);

  expect(command).toHaveBeenCalledWith(submitted([0, null]));
});

it("picks in the grid from the keyboard", async () => {
  const { command } = setup();
  await using screen = await renderCard(720);
  const first = screen.getByRole("radiogroup", { name: "Azure PowerShell" });
  const second = screen.getByRole("radiogroup", { name: "An alert at 80% storage" });

  await userEvent.click(first.getByRole("radio", { name: "In the cloud" }));
  // Arrows move across the lanes without picking; Space picks.
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(first.getByRole("radio", { name: "Of the cloud" })).toHaveFocus();
  await expect
    .element(first.getByRole("radio", { name: "In the cloud" }))
    .toHaveAttribute("aria-checked", "true");
  await userEvent.keyboard(" ");
  await expect
    .element(first.getByRole("radio", { name: "Of the cloud" }))
    .toHaveAttribute("aria-checked", "true");
  // Tab goes to the next row, where a number key picks a lane.
  await userEvent.keyboard("{Tab}");
  await expect.element(second.getByRole("radio", { name: "In the cloud" })).toHaveFocus();
  await userEvent.keyboard("2");
  await expect
    .element(second.getByRole("radio", { name: "Of the cloud" }))
    .toHaveAttribute("aria-checked", "true");
  await userEvent.click(screen.getByRole("button", { name: "Submit" }));

  expect(command).toHaveBeenCalledWith(submitted([1, 1]));
});

it("asks one item at a time on a narrow card, then reviews the picks", async () => {
  const { command } = setup();
  await using screen = await renderCard(360);
  const submit = screen.getByRole("button", { name: "Submit" });
  await expect.element(screen.getByRole("radiogroup", { name: "Azure PowerShell" })).toBeVisible();
  await expect.element(submit).toBeDisabled();

  // Two picks in one tick both land: the first moves on to the second item at once.
  (screen.getByRole("radio", { name: "Of the cloud" }).element() as HTMLElement).click();
  (screen.getByRole("button", { name: "I don't know" }).element() as HTMLElement).click();
  await expect.element(screen.getByRole("heading", { name: "Check your picks" })).toHaveFocus();
  await expect.element(submit).toBeEnabled();

  // Changing a pick from the review goes back to the review.
  await screen.getByRole("button", { name: "Change item 1" }).click();
  expect(document.activeElement?.textContent).toBe("Azure PowerShell");
  await userEvent.keyboard("1");
  await expect.element(screen.getByRole("heading", { name: "Check your picks" })).toHaveFocus();
  await expect.element(screen.getByRole("button", { name: "Item 1, In the cloud" })).toBeVisible();
  await userEvent.click(submit);

  expect(command).toHaveBeenCalledWith(submitted([0, null]));
});
