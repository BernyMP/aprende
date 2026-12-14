import {
  EnvironmentId,
  ProjectId,
  ThreadId,
  type LearningChain,
  type LearningKnowledgeView,
  type LearningProposition,
  type LearningReview,
} from "@aprende/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { KnowledgeList, PropositionRow } from "./KnowledgePage";

const ENV_ID = EnvironmentId.make("environment");
const THREAD_ID = ThreadId.make("thread-1");
const PROJECT_ID = ProjectId.make("project-1");

const proposition = (id: string, name: string, statement: string): LearningProposition =>
  ({
    id,
    name,
    statement,
    createdAt: "2026-11-01T00:00:00.000Z",
    sourceThreadIds: [THREAD_ID],
  }) as unknown as LearningProposition;

const idea = {
  id: "idea-1",
  name: "Spanning set",
  statement: "Vectors whose combinations reach the whole space.",
  createdAt: "2026-11-01T00:00:00.000Z",
  sourceThreadIds: [],
} as unknown as LearningProposition;

const propSpan = proposition(
  "p-span",
  "Spanning set",
  "Vectors whose linear combinations reach the whole space.",
);
const propBasis = proposition(
  "p-basis",
  "Basis",
  "A linearly independent spanning set for a vector space.",
);
const propDim = proposition(
  "p-dim",
  "Dimension",
  "Every basis of a finite-dimensional space has the same size.",
);

const chains: ReadonlyArray<LearningChain> = [
  {
    id: "c-1",
    premises: [propSpan.id],
    conclusion: propBasis.id,
    sourceThreadId: THREAD_ID,
    createdAt: "2026-11-02T00:00:00.000Z",
  } as unknown as LearningChain,
  {
    id: "c-2",
    premises: [propBasis.id],
    conclusion: propDim.id,
    sourceThreadId: THREAD_ID,
    createdAt: "2026-11-03T00:00:00.000Z",
  } as unknown as LearningChain,
];

vi.mock("../../state/use-atom-command", () => {
  const build = async ({ input }: { input: { propositionIds: string[] } }) => ({
    _tag: "Success",
    value: {
      cards: input.propositionIds.map((propositionId) => ({
        propositionId,
        name: propositionId,
        statement: "A test idea",
        coversCount: 0,
        coversNames: [],
        fragilePremiseNames: [],
      })),
      totalDue: 3,
      frontierCount: 1,
      coveredByFrontier: 2,
    },
  });
  const grade = async () => ({ _tag: "Success", value: { refreshedPremises: [] } });
  return {
    useAtomCommand: (_command: unknown, options?: { label?: string }) =>
      options?.label === "build a quick review" ? build : grade,
  };
});

function row(onEdit: (name: string, statement: string) => Promise<boolean>) {
  return (
    <ul>
      <PropositionRow
        canManage
        environmentId={ENV_ID}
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

it("keeps the current review and its summary when grading refreshes the due ideas", async () => {
  const frontierReviews: ReadonlyArray<LearningReview> = [
    {
      propositionId: propSpan.id,
      dueAt: "2026-11-10T00:00:00.000Z",
      due: true,
      retrievability: 0.45,
      lastReviewedAt: "2026-11-01T00:00:00.000Z",
      snoozedUntil: null,
      isFrontier: false,
    } as unknown as LearningReview,
    {
      propositionId: propBasis.id,
      dueAt: "2026-11-11T00:00:00.000Z",
      due: true,
      retrievability: 0.55,
      lastReviewedAt: "2026-11-01T00:00:00.000Z",
      snoozedUntil: null,
      isFrontier: false,
    } as unknown as LearningReview,
    {
      propositionId: propDim.id,
      dueAt: "2026-11-12T00:00:00.000Z",
      due: true,
      retrievability: 0.65,
      lastReviewedAt: "2026-11-02T00:00:00.000Z",
      snoozedUntil: null,
      isFrontier: true,
      coversCount: 2,
    } as unknown as LearningReview,
  ];

  const knowledge: LearningKnowledgeView = {
    propositions: [
      propSpan,
      propBasis,
      propDim,
      {
        ...proposition("elsewhere", "Unrelated topic", "From another goal"),
        sourceThreadIds: [ThreadId.make("elsewhere")],
      },
    ],
    chains,
    sessions: [
      {
        threadId: ThreadId.make("elsewhere"),
        projectId: ProjectId.make("elsewhere"),
        title: "Other session",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
      {
        threadId: THREAD_ID,
        projectId: PROJECT_ID,
        title: "Linear algebra foundations",
        createdAt: "2026-11-01T00:00:00.000Z",
      } as unknown as LearningKnowledgeView["sessions"][number],
    ],
    reviews: [
      ...frontierReviews,
      { ...frontierReviews[2]!, propositionId: "elsewhere", retrievability: 0.01 },
    ],
    merged: [],
    deleted: [],
  };

  await using screen = await render(
    <div className="flex h-[640px] w-[1080px] flex-col">
      <KnowledgeList
        canReview
        environmentId={ENV_ID}
        knowledge={knowledge}
        search={{ subject: PROJECT_ID }}
      />
    </div>,
    { router: "/knowledge" },
  );

  expect(screen.getByText("Unrelated topic").query()).toBeNull();
  expect(screen.getByRole("checkbox").query()).toBeNull();
  expect(screen.getByRole("button", { name: /Snooze/ }).query()).toBeNull();
  await screen.getByRole("button", { name: "Quick review" }).click();
  await expect.element(page.getByText(propDim.id, { exact: true })).toBeVisible();
  await userEvent.keyboard(" ");
  await expect.element(page.getByText("A test idea")).toBeVisible();
  await userEvent.keyboard("4");
  await expect.element(page.getByText("Review complete")).toBeVisible();
  await screen.rerender(
    <div className="flex h-[640px] w-[1080px] flex-col">
      <KnowledgeList
        canReview
        environmentId={ENV_ID}
        knowledge={{ ...knowledge, reviews: [] }}
        search={{ subject: PROJECT_ID }}
      />
    </div>,
  );
  await expect.element(page.getByText("Review complete")).toBeVisible();
});
