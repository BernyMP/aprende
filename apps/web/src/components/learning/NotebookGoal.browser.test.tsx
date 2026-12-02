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

it("saves an exam date, counts down to it, and clears it once it has passed", async () => {
  const onSave = vi.fn(async (_patch: unknown) => true);
  await using screen = await render(strip({ goalText: "Pass the final" }, "2026-12-01", onSave));

  await screen.getByRole("button", { name: "Edit" }).click();
  await userEvent.fill(screen.getByLabelText("Exam date"), "2026-12-18");
  await screen.getByRole("button", { name: "Save" }).click();
  expect(onSave).toHaveBeenLastCalledWith({
    goalKind: null,
    goalText: "Pass the final",
    examDate: "2026-12-18",
  });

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
  expect(onSave).toHaveBeenLastCalledWith({
    goalKind: null,
    goalText: "Pass the final",
    examDate: null,
  });
});
