import { EnvironmentId, type LearningProposition } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { PropositionRow } from "./KnowledgePage";

const idea = {
  id: "idea-1",
  name: "Spanning set",
  statement: "Vectors whose combinations reach the whole space.",
  createdAt: "2026-11-01T00:00:00.000Z",
  sourceThreadIds: [],
} as unknown as LearningProposition;

function row(onEdit: (name: string, statement: string) => Promise<boolean>) {
  return (
    <ul>
      <PropositionRow
        environmentId={EnvironmentId.make("environment")}
        proposition={idea}
        chains={[]}
        propositionsById={new Map()}
        sessionsById={new Map()}
        review={undefined}
        included={[]}
        onSnooze={() => {}}
        checked={false}
        onCheckedChange={() => {}}
        onReveal={() => {}}
        busy={false}
        onEdit={onEdit}
        onDelete={() => {}}
        onUnmerge={() => {}}
      />
    </ul>
  );
}

it("edits an idea in place: Escape cancels back to its menu, and Save sends only a change", async () => {
  const onEdit = vi.fn(async (_name: string, _statement: string) => true);
  await using screen = await render(row(onEdit));
  const more = screen.getByRole("button", { name: "More for Spanning set" });

  await more.click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect.element(screen.getByLabelText("Idea name")).toHaveFocus();
  await userEvent.keyboard(" of vectors{Escape}");
  await expect.element(screen.getByLabelText("Idea name")).not.toBeInTheDocument();
  await expect.element(more).toHaveFocus();
  expect(onEdit).not.toHaveBeenCalled();

  await more.click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await screen.getByRole("button", { name: "Save" }).click();
  await expect.element(more).toHaveFocus();
  expect(onEdit).not.toHaveBeenCalled();

  await more.click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await userEvent.fill(screen.getByLabelText("Idea name"), "  Span  ");
  await screen.getByRole("button", { name: "Save" }).click();
  expect(onEdit).toHaveBeenCalledWith("Span", idea.statement);
  await expect.element(more).toHaveFocus();
});
