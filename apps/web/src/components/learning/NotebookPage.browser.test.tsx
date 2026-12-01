import type { EnvironmentThreadShell } from "@aprende/client-runtime/state/models";
import { EnvironmentId, type LearningOutlineTopic } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { TopicRow } from "./NotebookPage";

const topic = {
  id: "topic-1",
  title: "Limits",
  summary: "What a function approaches",
  status: "todo",
} as LearningOutlineTopic;

function row(onStart: () => void, latestLesson?: EnvironmentThreadShell) {
  return (
    <ol>
      <TopicRow
        environmentId={EnvironmentId.make("environment")}
        topic={topic}
        progress={latestLesson === undefined ? "todo" : "inProgress"}
        latestLesson={latestLesson}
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

it("starts a topic from its row, by click or keyboard, but not from its menu", async () => {
  const onStart = vi.fn();
  await using screen = await render(row(onStart));
  const topicRow = screen.getByRole("button", { name: /Start: Limits/ });

  await screen.getByRole("button", { name: "More for Limits" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  expect(onStart).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");

  await topicRow.click();
  expect(onStart).toHaveBeenCalledTimes(1);
  topicRow.element().focus();
  await userEvent.keyboard("{Enter}");
  expect(onStart).toHaveBeenCalledTimes(2);
});

it("continues a started topic by linking its row to the lesson", async () => {
  const onStart = vi.fn();
  const lesson = { id: "thread-1" } as EnvironmentThreadShell;
  await using screen = await render(row(onStart, lesson));
  await expect
    .element(screen.getByRole("link", { name: /Continue: Limits/ }))
    .toHaveAttribute("href", "/environment/thread-1");
  expect(screen.getByRole("button", { name: /Start/ }).query()).toBeNull();
});
