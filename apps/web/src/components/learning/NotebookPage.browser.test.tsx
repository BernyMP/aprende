import { EnvironmentId, type LearningOutlineTopic } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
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
