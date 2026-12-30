import { EnvironmentId, ProjectId, type LearningSprint } from "@aprende/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { InstantSprintDialog } from "./InstantSprintDialog";

interface MockState {
  sprint: LearningSprint;
  buildCalls: Array<unknown>;
  gradedCalls: Array<{ propositionId: string; grade: string }>;
  refreshedPerCall: number;
  refuseNext?: boolean;
  startPractice: ReturnType<typeof vi.fn>;
}

const mockState: MockState = {
  sprint: {
    cards: [],
    totalDue: 0,
    frontierCount: 0,
    coveredByFrontier: 0,
  },
  buildCalls: [],
  gradedCalls: [],
  refreshedPerCall: 0,
  startPractice: vi.fn(),
};

vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: (_command: unknown, options?: { readonly label?: string }) => {
    if (options?.label === "build a quick review") {
      return async (args: { input: unknown }) => {
        mockState.buildCalls.push(args.input);
        return { _tag: "Success" as const, value: mockState.sprint };
      };
    }
    return async (args: { input: { propositionId: string; grade: string } }) => {
      mockState.gradedCalls.push(args.input);
      if (mockState.refuseNext) {
        mockState.refuseNext = false;
        return { _tag: "Failure" };
      }
      const refreshedPremises =
        args.input.grade === "solid" || args.input.grade === "instant"
          ? Array.from({ length: mockState.refreshedPerCall }, (_, idx) => ({
              propositionId: `p-base-${idx}`,
              name: `Premise ${idx + 1}`,
              credit: 0.5,
            }))
          : [];
      return {
        _tag: "Success" as const,
        value: {
          propositionId: args.input.propositionId,
          nextDueAt: "2026-12-20T00:00:00.000Z",
          refreshedPremises,
        },
      };
    };
  },
}));

vi.mock("./usePracticeSession", () => ({
  usePracticeSession: () => mockState.startPractice,
}));

const ENV_ID = EnvironmentId.make("env-1");
const PROJECT_ID = ProjectId.make("proj-1");

function setup(sprint: LearningSprint, refreshedPerCall = 2) {
  mockState.sprint = sprint;
  mockState.buildCalls = [];
  mockState.gradedCalls = [];
  mockState.refreshedPerCall = refreshedPerCall;
  mockState.startPractice = vi.fn().mockResolvedValue(true);
}

describe("InstantSprintDialog", () => {
  it("keeps a self-rating distinct from application and offers real practice after recall", async () => {
    const project = { id: PROJECT_ID, environmentId: ENV_ID, title: "Discounts" } as never;
    setup(
      {
        cards: [
          {
            propositionId: "percent-id",
            name: "Which base?",
            statement: "Identify the original price first.",
            retrievability: 0.5,
            coversCount: 0,
            coversNames: [],
            fragilePremiseNames: [],
          },
        ],
        totalDue: 1,
        frontierCount: 1,
        coveredByFrontier: 0,
      },
      0,
    );
    const onOpenChange = vi.fn();
    await using screen = await render(
      <InstantSprintDialog
        open
        onOpenChange={onOpenChange}
        environmentId={ENV_ID}
        project={project}
        projectId={PROJECT_ID}
        title="Discounts"
      />,
      // Dialog uses mocked usePracticeSession and renders no router links.
      { router: false },
    );
    await userEvent.click(screen.getByRole("button", { name: "Reveal answer" }));
    await userEvent.keyboard("3");
    await expect
      .element(screen.getByText(/Your rating was saved.*Next review on Home/))
      .toBeVisible();
    await expect.element(screen.getByText("Identify the original price first.")).toBeVisible();
    expect(mockState.startPractice).not.toHaveBeenCalled();
    mockState.startPractice.mockRejectedValueOnce(new Error("connection lost"));
    const practice = screen.getByRole("button", { name: "Try a new situation" });
    await userEvent.click(practice);
    await expect.element(screen.getByRole("alert")).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
    await userEvent.click(practice);
    expect(mockState.gradedCalls).toHaveLength(1);
    expect(mockState.startPractice).toHaveBeenCalledWith(
      project,
      [{ id: "percent-id", name: "Which base?", statement: "Identify the original price first." }],
      "apply",
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("offers a fresh situation after two recalls and picks a solid idea before an instant one", async () => {
    const project = { id: PROJECT_ID, environmentId: ENV_ID, title: "Averages" } as never;
    const cards = ["Equal shares", "Meeting a goal"].map((name, index) => ({
      propositionId: "idea-" + index,
      name,
      statement: index ? "A long day can balance a short one." : "Divide the total by the count.",
      retrievability: 0.5,
      coversCount: 0,
      coversNames: [],
      fragilePremiseNames: [],
    }));
    setup({ cards, totalDue: 2, frontierCount: 2, coveredByFrontier: 0 }, 0);
    await using screen = await render(
      <InstantSprintDialog
        open
        onOpenChange={vi.fn()}
        environmentId={ENV_ID}
        project={project}
        projectId={PROJECT_ID}
        title="Averages"
      />,
      // Dialog uses mocked usePracticeSession and renders no router links.
      { router: false },
    );
    for (const rating of ["4", "3"]) {
      await userEvent.click(screen.getByRole("button", { name: "Reveal answer" }));
      await userEvent.keyboard(rating);
    }
    await expect.element(screen.getByText(/You rated 2 ideas/)).toBeVisible();
    const practice = screen.getByRole("button", { name: "Try a new situation" });
    await expect.element(practice).toBeVisible();
    await userEvent.click(practice);
    expect(mockState.gradedCalls).toHaveLength(2);
    expect(mockState.startPractice).toHaveBeenCalledExactlyOnceWith(
      project,
      [{ id: "idea-1", name: "Meeting a goal", statement: "A long day can balance a short one." }],
      "apply",
    );
  });

  it("runs a 0ms keyboard-driven FIRe sprint and offers tutor repair for missed ideas", async () => {
    setup({
      cards: [
        {
          propositionId: "p-top-1",
          name: "Const assertions lock literals",
          statement: "as const prevents widening of nested object properties.",
          retrievability: 0.62,
          coversCount: 2,
          coversNames: ["Literal types", "Mutable widening"],
          fragilePremiseNames: [],
        },
        {
          propositionId: "p-top-2",
          name: "Excess property check",
          statement: "Fresh object literals reject unknown keys.",
          retrievability: 0.55,
          coversCount: 0,
          coversNames: [],
          fragilePremiseNames: ["Structural assignability"],
        },
      ],
      totalDue: 4,
      frontierCount: 2,
      coveredByFrontier: 2,
    });

    const onOpenChange = vi.fn();
    await using screen = await render(
      <InstantSprintDialog
        open
        onOpenChange={onOpenChange}
        environmentId={ENV_ID}
        projectId={PROJECT_ID}
        project={
          {
            id: PROJECT_ID,
            environmentId: ENV_ID,
            title: "TypeScript",
          } as never
        }
        title="TypeScript"
      />,
      { router: false }, // Dialog does not use router links
    );

    await expect.element(screen.getByText("Const assertions lock literals")).toBeInTheDocument();
    await expect.element(screen.getByText("Also reviews 2 related ideas")).toBeInTheDocument();

    // Press Space to reveal card 1, then press 4 for Instant.
    await userEvent.keyboard(" ");
    await expect
      .element(screen.getByText("as const prevents widening of nested object properties."))
      .toBeInTheDocument();
    await userEvent.keyboard("4");

    // Advances immediately to card 2 and shows FIRe boost confirmation.
    await expect.element(screen.getByText("Excess property check")).toBeInTheDocument();
    await expect
      .element(screen.getByText("Worth revisiting: Structural assignability"))
      .toBeInTheDocument();
    await expect.element(screen.getByText("Reviewed 2 related ideas")).toBeInTheDocument();

    // Reveal card 2 and grade 1 (Missed).
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("1");

    await expect.element(screen.getByText("Review complete")).toBeInTheDocument();
    expect(mockState.gradedCalls).toEqual([
      { propositionId: "p-top-1", grade: "instant" },
      { propositionId: "p-top-2", grade: "missed" },
    ]);

    // Repair button launches tutor only for the missed idea.
    const repairButton = screen.getByRole("button", { name: "Practice with your tutor" });
    await expect.element(repairButton).toBeInTheDocument();
    await userEvent.click(repairButton);
    expect(mockState.startPractice).toHaveBeenCalledWith(
      expect.objectContaining({ id: PROJECT_ID }),
      [
        {
          id: "p-top-2",
          name: "Excess property check",
          statement: "Fresh object literals reject unknown keys.",
        },
      ],
      "repair",
    );
  });
  it("keeps its queue and its place when the list behind it changes after a grade", async () => {
    const card = (propositionId: string) => ({
      propositionId,
      name: `Idea ${propositionId}`,
      statement: `Statement ${propositionId}`,
      retrievability: 0.5,
      coversCount: 0,
      coversNames: [],
      fragilePremiseNames: [],
    });
    setup(
      {
        cards: [card("a"), card("b"), card("c")],
        totalDue: 3,
        frontierCount: 3,
        coveredByFrontier: 0,
      },
      0,
    );
    const dialog = (propositionIds: ReadonlyArray<string>) => (
      <InstantSprintDialog
        open
        onOpenChange={vi.fn()}
        environmentId={ENV_ID}
        projectId={PROJECT_ID}
        propositionIds={propositionIds}
        title="TypeScript"
      />
    );
    await using screen = await render(dialog(["a", "b", "c"]), {
      router: false, // Dialog does not use router links
    });

    await expect.element(screen.getByText("Card 1 of 3")).toBeInTheDocument();
    // Drafting a concrete example must not reveal the answer or submit a numeric grade.
    const draft = screen.getByRole("textbox", { name: "Your explanation" });
    await userEvent.click(draft);
    await userEvent.keyboard("Use 3 examples");
    expect(mockState.gradedCalls).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Reveal answer" }));
    await expect.element(screen.getByText("Use 3 examples")).toBeVisible();
    await expect.element(screen.getByText("Statement a")).toBeVisible();
    mockState.refuseNext = true;
    await userEvent.keyboard("3");
    await expect.element(screen.getByRole("alert")).toBeVisible();
    await expect.element(screen.getByText("Card 1 of 3")).toBeInTheDocument();
    await expect.element(screen.getByText("Use 3 examples")).toBeVisible();
    await userEvent.keyboard("3");
    await expect.element(draft).toHaveValue("");
    // The graded idea is no longer due, so the page behind hands the dialog a shorter list.
    await screen.rerender(dialog(["b", "c"]));

    await expect.element(screen.getByText("Card 2 of 3")).toBeInTheDocument();
    await expect.element(screen.getByText("Idea b")).toBeInTheDocument();
    expect(mockState.buildCalls).toEqual([
      { projectId: PROJECT_ID, propositionIds: ["a", "b", "c"] },
    ]);
  });
});
