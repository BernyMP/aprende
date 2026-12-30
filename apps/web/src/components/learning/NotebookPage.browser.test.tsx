import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { EnvironmentId, type LearningOutlineTopic } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({ update: vi.fn() }));

vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.update) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (() => true) as never,
}));

import { ArchivedGoalNotice, GoalTitle } from "./goalActions";
import { TopicRow } from "./NotebookPage";

const topic = {
  id: "topic-1",
  title: "Limits",
  summary: "What a function approaches",
  status: "todo",
} as LearningOutlineTopic;

function row(onStart: () => void) {
  return (
    <ol>
      <TopicRow
        environmentId={EnvironmentId.make("environment")}
        topic={topic}
        progress="todo"
        freshness={null}
        latestLesson={undefined}
        canMoveUp={false}
        canMoveDown
        starting={false}
        onStart={onStart}
        onEdit={async () => true}
        onMove={() => {}}
        onRemove={() => {}}
      />
    </ol>
  );
}

it("opening a row's menu does not start the topic", async () => {
  const onStart = vi.fn();
  await using screen = await render(row(onStart));

  await screen.getByRole("button", { name: "More for Limits" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  expect(onStart).not.toHaveBeenCalled();
});

it("renames a goal, archives it off Today, and restores it", async () => {
  state.update.mockReset().mockResolvedValue({ _tag: "Success" });
  const goal = {
    id: "goal-sql",
    environmentId: "environment",
    title: "Learn SQL jions",
    archivedAt: null,
  } as unknown as EnvironmentProject;
  const view = (project: EnvironmentProject) => (
    <>
      <GoalTitle project={project} />
      <ArchivedGoalNotice project={project} />
    </>
  );
  await using screen = await render(view(goal));
  const change = (input: object) =>
    expect(state.update).toHaveBeenLastCalledWith({
      environmentId: "environment",
      input: { projectId: "goal-sql", ...input },
    });

  await screen.getByRole("button", { name: "More for Learn SQL jions" }).click();
  await page.getByRole("menuitem", { name: "Rename goal" }).click();
  await userEvent.fill(screen.getByRole("textbox", { name: "Goal title" }), "Learn SQL joins");
  await userEvent.keyboard("{Enter}");
  change({ title: "Learn SQL joins" });

  await screen.getByRole("button", { name: "More for Learn SQL jions" }).click();
  await page.getByRole("menuitem", { name: "Archive goal" }).click();
  change({ archived: true });

  await screen.rerender(view({ ...goal, archivedAt: "2026-12-14T00:00:00.000Z" }));
  await expect.element(screen.getByRole("status")).toMatchTextContent("It is off Today");
  await screen.getByRole("button", { name: "Restore to Today" }).click();
  change({ archived: false });
});
