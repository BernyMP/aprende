import type { LearningNotebookGoal } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { NotebookGoalStrip } from "./NotebookGoal";

const strip = (
  goal: LearningNotebookGoal,
  today: string,
  onSave: (patch: unknown) => Promise<boolean>,
) => <NotebookGoalStrip goal={goal} today={today} canEdit onSave={onSave} />;

it("saves what changed, counts down to the exam, and clears it once it has passed", async () => {
  const onSave = vi.fn(async (_patch: unknown) => true);
  await using screen = await render(strip({ goalText: "Pass the final" }, "2026-12-01", onSave));

  await screen.getByRole("button", { name: "Edit" }).click();
  await expect.element(screen.getByLabelText("What it is for")).toBeVisible();
  await userEvent.fill(screen.getByLabelText("Exam date"), "2026-12-18");
  await screen.getByRole("button", { name: "Save" }).click();
  expect(onSave).toHaveBeenLastCalledWith({ examDate: "2026-12-18" });

  const goal = { goalText: "Pass the final", examDate: "2026-12-18" };
  await screen.rerender(strip(goal, "2026-12-01", onSave));
  await expect.element(screen.getByText(/17 days left/)).toBeVisible();

  await screen.rerender(strip(goal, "2026-12-19", onSave));
  await expect.element(screen.getByText(/Exam passed/)).toBeVisible();
  await screen.getByRole("button", { name: "Clear exam date" }).click();
  expect(onSave).toHaveBeenLastCalledWith({ examDate: null });

  // Emptying the field in the form clears it too.
  await screen.getByRole("button", { name: "Update" }).click();
  await userEvent.clear(screen.getByLabelText("Exam date"));
  await screen.getByRole("button", { name: "Save" }).click();
  expect(onSave).toHaveBeenLastCalledWith({ examDate: null });
});

it("cancels on Escape, back to the button that opened it, and never saves half a date", async () => {
  const onSave = vi.fn(async (_patch: unknown) => true);
  await using screen = await render(strip({}, "2026-12-01", onSave));

  const open = screen.getByRole("button", { name: "Set a goal or exam date" });
  await open.click();
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("form", { name: "Notebook goal" })).not.toBeInTheDocument();
  await expect.element(open).toHaveFocus();

  await open.click();
  await userEvent.click(screen.getByLabelText("Exam date"));
  await userEvent.keyboard("12");
  await screen.getByRole("button", { name: "Save" }).click();
  await expect.element(screen.getByText("Finish the exam date or clear it.")).toBeVisible();
  expect(onSave).not.toHaveBeenCalled();
  await userEvent.click(screen.getByLabelText("Exam date"));
  await userEvent.keyboard("{Backspace}");
  await expect
    .element(screen.getByText("Finish the exam date or clear it."))
    .not.toBeInTheDocument();
});
