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
import { KnowledgeAtlas } from "./KnowledgeAtlas";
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

const reviews: ReadonlyArray<LearningReview> = [
  {
    propositionId: propSpan.id,
    dueAt: "2026-11-10T00:00:00.000Z",
    due: true,
    retrievability: 0.62,
    lastReviewedAt: "2026-11-01T00:00:00.000Z",
    snoozedUntil: null,
  } as unknown as LearningReview,
  {
    propositionId: propBasis.id,
    dueAt: "2099-12-20T00:00:00.000Z",
    due: false,
    retrievability: 0.94,
    lastReviewedAt: "2026-12-01T00:00:00.000Z",
    snoozedUntil: null,
    implicitBoosts: 2,
    lastImplicitAt: "2026-12-05T00:00:00.000Z",
    fragilePremiseIds: [propSpan.id],
  } as unknown as LearningReview,
  {
    propositionId: propDim.id,
    dueAt: "2099-12-25T00:00:00.000Z",
    due: false,
    retrievability: 0.96,
    lastReviewedAt: "2026-12-02T00:00:00.000Z",
    snoozedUntil: null,
  } as unknown as LearningReview,
];

function row(onEdit: (name: string, statement: string) => Promise<boolean>) {
  return (
    <ul>
      <PropositionRow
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

it("renders the Atlas view from KnowledgeList when layout=atlas and lets the learner toggle to it", async () => {
  const knowledge: LearningKnowledgeView = {
    propositions: [propSpan, propBasis, propDim],
    chains,
    sessions: [
      {
        threadId: THREAD_ID,
        projectId: PROJECT_ID,
        title: "Linear algebra foundations",
        createdAt: "2026-11-01T00:00:00.000Z",
      } as unknown as LearningKnowledgeView["sessions"][number],
    ],
    reviews,
    merged: [],
    deleted: [],
  };

  await using screen = await render(
    <div className="flex h-[640px] w-[1024px] flex-col">
      <KnowledgeList environmentId={ENV_ID} knowledge={knowledge} search={{}} />
    </div>,
    { router: "/knowledge" },
  );

  // Starts in list view and shows subtle FIRe & fragile foundation signals.
  await expect
    .element(screen.getByRole("button", { name: "Atlas" }))
    .toHaveAttribute("aria-pressed", "false");
  await expect.element(screen.getByText(/Reinforced via derived ideas/)).toBeVisible();

  // Clicking Atlas updates the route search to layout=atlas.
  await screen.getByRole("button", { name: "Atlas" }).click();
  expect(screen.router?.state.location.searchStr).toContain("layout=atlas");

  await screen.rerender(
    <div className="flex h-[640px] w-[1024px] flex-col">
      <KnowledgeList environmentId={ENV_ID} knowledge={knowledge} search={{ layout: "atlas" }} />
    </div>,
  );

  await expect
    .element(screen.getByRole("button", { name: "Atlas" }))
    .toHaveAttribute("aria-pressed", "true");
  expect(screen.container.querySelectorAll("[data-atlas-node]")).toHaveLength(3);
  expect(screen.container.querySelectorAll("[data-atlas-edge]")).toHaveLength(2);
});

it("selects a node in KnowledgeAtlas, shows upstream/downstream links in Inspector, and fires Practice actions", async () => {
  const onPractice = vi.fn();
  const propositions = [propSpan, propBasis, propDim];
  const byId = new Map(propositions.map((entry) => [entry.id, entry]));
  const reviewsById = new Map(reviews.map((entry) => [entry.propositionId, entry]));

  await using screen = await render(
    <div className="flex h-[640px] w-[1080px] flex-col">
      <KnowledgeAtlas
        environmentId={ENV_ID}
        propositions={propositions}
        allPropositionsById={byId}
        chains={chains}
        reviewsById={reviewsById}
        sessionsById={new Map()}
        includedByPropositionId={new Map()}
        onPractice={onPractice}
        practicing={false}
        canPractice
        onSnooze={() => {}}
        busy={false}
        onEdit={null}
        onDelete={null}
        onUnmerge={null}
      />
    </div>,
    { router: "/knowledge?layout=atlas" },
  );

  expect(screen.container.querySelectorAll("[data-atlas-edge]")).toHaveLength(2);

  // Select the middle node ("Basis").
  const basisNode = screen.container.querySelector<HTMLButtonElement>(
    `[data-atlas-node="${propBasis.id}"]`,
  )!;
  await userEvent.click(basisNode);

  const inspector = screen.getByRole("complementary", { name: "Idea inspector" });
  await expect.element(inspector).toBeVisible();
  await expect
    .element(inspector.getByText("A linearly independent spanning set for a vector space."))
    .toBeVisible();
  await expect
    .element(inspector.getByText("Reinforced 2 times implicitly via derived ideas."))
    .toBeVisible();

  // Upstream ("Follows from") and downstream ("Supports") sections are populated.
  const followsFrom = inspector.getByRole("region", { name: "Follows from" });
  await expect.element(followsFrom.getByRole("button", { name: "Spanning set" })).toBeVisible();
  const supports = inspector.getByRole("region", { name: "Supports" });
  await expect.element(supports.getByRole("button", { name: "Dimension" })).toBeVisible();

  // Practice actions wire the exact target sets.
  await inspector.getByRole("button", { name: "Practice this" }).click();
  expect(onPractice).toHaveBeenLastCalledWith([propBasis]);

  await inspector.getByRole("button", { name: "Practice with foundations" }).click();
  expect(onPractice).toHaveBeenLastCalledWith([propSpan, propBasis]);

  // Clicking an upstream premise chip shifts focus & Inspector to that premise.
  await followsFrom.getByRole("button", { name: "Spanning set" }).click();
  await expect
    .element(inspector.getByText("Vectors whose linear combinations reach the whole space."))
    .toBeVisible();
});

it("compresses due reviews to frontier roots in KnowledgeList and spotlights them in KnowledgeAtlas", async () => {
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
    propositions: [propSpan, propBasis, propDim],
    chains,
    sessions: [
      {
        threadId: THREAD_ID,
        projectId: PROJECT_ID,
        title: "Linear algebra foundations",
        createdAt: "2026-11-01T00:00:00.000Z",
      } as unknown as LearningKnowledgeView["sessions"][number],
    ],
    reviews: frontierReviews,
    merged: [],
    deleted: [],
  };

  await using screen = await render(
    <div className="flex h-[640px] w-[1080px] flex-col">
      <KnowledgeList environmentId={ENV_ID} knowledge={knowledge} search={{}} />
    </div>,
    { router: "/knowledge" },
  );

  // List view shows the calm compressed PracticeBar copy and Frontier row indicators.
  await expect.element(screen.getByText("1 frontier check covers all 3 due ideas")).toBeVisible();
  await expect.element(screen.getByText("Frontier")).toBeVisible();
  await expect.element(screen.getByText("Covers 2 due foundations")).toBeVisible();

  // Switch to Atlas view and verify the frontier pill, filter toggle, and Inspector callout.
  await screen.rerender(
    <div className="flex h-[640px] w-[1080px] flex-col">
      <KnowledgeList environmentId={ENV_ID} knowledge={knowledge} search={{ layout: "atlas" }} />
    </div>,
  );

  const frontierFilter = screen.getByRole("button", { name: "Frontier (1)" });
  await expect.element(frontierFilter).toBeVisible();
  await expect.element(frontierFilter).toHaveAttribute("aria-pressed", "false");

  const dimNode = screen.container.querySelector<HTMLButtonElement>(
    `[data-atlas-node="${propDim.id}"]`,
  )!;
  const spanNode = screen.container.querySelector<HTMLButtonElement>(
    `[data-atlas-node="${propSpan.id}"]`,
  )!;
  expect(dimNode.dataset.atlasFrontier).toBe("true");
  expect(dimNode.textContent).toContain("Frontier +2");

  // Activating the Frontier filter spotlights frontier roots and dims non-frontier nodes.
  await frontierFilter.click();
  await expect.element(frontierFilter).toHaveAttribute("aria-pressed", "true");
  expect(dimNode.dataset.atlasReceded).toBeUndefined();
  expect(spanNode.dataset.atlasReceded).toBe("true");

  // Clicking the frontier node opens Inspector with the FIRe capability callout.
  await userEvent.click(dimNode);
  const inspector = screen.getByRole("complementary", { name: "Idea inspector" });
  await expect
    .element(
      inspector.getByText(
        "Frontier capability: solving this cleanly refreshes 2 due foundations via FIRe.",
      ),
    )
    .toBeVisible();
});
