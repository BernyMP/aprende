import "~/index.css";

import { EnvironmentId, ProjectId, ThreadId, type LearningFieldGuide } from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";

vi.mock(import("../chat/HtmlRenderFrame"), () => ({
  HtmlRenderFrame: (props: {
    readonly htmlRender: {
      readonly attachmentId: string;
      readonly title: string;
      readonly height: number;
    };
  }) => (
    <div
      data-testid="mock-html-render-frame"
      data-attachment-id={props.htmlRender.attachmentId}
      data-height={props.htmlRender.height}
    >
      {props.htmlRender.title}
    </div>
  ),
}));

import { FieldGuideCard } from "./FieldGuideCard";

const environmentId = EnvironmentId.make("environment");
const threadRef = { environmentId, threadId: ThreadId.make("thread-guide-1") };

const fullGuide: LearningFieldGuide = {
  id: "guide-1",
  threadId: threadRef.threadId,
  projectId: ProjectId.make("project-1"),
  topicId: "topic-1",
  title: "JavaScript Event Loop",
  summary:
    "One call stack, a microtask queue that drains completely, and macrotasks one at a time.",
  invariants: [
    "Microtasks always drain to empty before the next macrotask runs.",
    "Rendering happens between tasks, never mid-microtask.",
  ],
  traps: [
    {
      mistake: "Assuming setTimeout(fn, 0) runs before a resolved Promise.then.",
      fix: "Promise callbacks enqueue as microtasks, so they always beat timers.",
    },
  ],
  labAttachmentId: "att-lab-42",
  labTitle: "Event loop simulator",
  labHeight: 420,
  updatedAt: "2026-12-01T00:00:00.000Z",
};

it("renders invariants, repaired traps, pinned interactive lab, and triggers 60s Refresh", async () => {
  let resolveRefresh!: () => void;
  const onRefresh = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        resolveRefresh = resolve;
      }),
  );

  await using screen = await render(
    <FieldGuideCard
      guide={fullGuide}
      environmentId={environmentId}
      threadRef={threadRef}
      onRefresh={onRefresh}
    />,
  );

  await expect.element(screen.getByText("JavaScript Event Loop")).toBeVisible();
  await expect
    .element(screen.getByText("Microtasks always drain to empty before the next macrotask runs."))
    .toBeVisible();
  await expect
    .element(screen.getByText("Assuming setTimeout(fn, 0) runs before a resolved Promise.then."))
    .toBeVisible();
  await expect
    .element(
      screen.getByText("Promise callbacks enqueue as microtasks, so they always beat timers."),
    )
    .toBeVisible();

  const frame = screen.getByTestId("mock-html-render-frame");
  await expect.element(frame).toBeVisible();
  await expect.element(frame).toHaveAttribute("data-attachment-id", "att-lab-42");
  await expect.element(frame).toHaveAttribute("data-height", "420");

  const refreshButton = screen.getByRole("button", { name: "60s Refresh" });
  await userEvent.click(refreshButton);
  expect(onRefresh).toHaveBeenCalledOnce();
  await expect.element(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();

  resolveRefresh();
  await expect.element(screen.getByRole("button", { name: "60s Refresh" })).toBeEnabled();
});

it("omits optional traps, interactive model, and refresh footer when absent", async () => {
  const minimalGuide: LearningFieldGuide = {
    ...fullGuide,
    id: "guide-minimal",
    traps: [],
    labAttachmentId: null,
    labTitle: null,
    labHeight: null,
  };

  await using screen = await render(
    <FieldGuideCard guide={minimalGuide} environmentId={environmentId} />,
  );

  await expect.element(screen.getByText("JavaScript Event Loop")).toBeVisible();
  await expect.element(screen.getByText("Traps repaired")).not.toBeInTheDocument();
  await expect.element(screen.getByTestId("mock-html-render-frame")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "60s Refresh" })).not.toBeInTheDocument();
});
