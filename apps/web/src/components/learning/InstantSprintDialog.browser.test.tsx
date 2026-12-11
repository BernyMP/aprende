import { EnvironmentId, ProjectId, type LearningSprint } from "@aprende/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { InstantSprintDialog } from "./InstantSprintDialog";

interface MockState {
  sprint: LearningSprint;
  gradedCalls: Array<{ propositionId: string; grade: string }>;
  refreshedPerCall: number;
  startPractice: ReturnType<typeof vi.fn>;
}

const mockState: MockState = {
  sprint: {
    cards: [],
    totalDue: 0,
    frontierCount: 0,
    coveredByFrontier: 0,
  },
  gradedCalls: [],
  refreshedPerCall: 0,
  startPractice: vi.fn(),
};

vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: (_command: unknown, options?: { readonly label?: string }) => {
    if (options?.label === "build instant sprint") {
      return async () => ({ _tag: "Success" as const, value: mockState.sprint });
    }
    return async (args: { input: { propositionId: string; grade: string } }) => {
      mockState.gradedCalls.push(args.input);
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
  mockState.gradedCalls = [];
  mockState.refreshedPerCall = refreshedPerCall;
  mockState.startPractice = vi.fn().mockResolvedValue(true);
}

describe("InstantSprintDialog", () => {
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
    await expect.element(screen.getByText("Refreshes +2 premises")).toBeInTheDocument();

    // Press Space to reveal card 1, then press 4 for Instant.
    await userEvent.keyboard(" ");
    await expect
      .element(screen.getByText("as const prevents widening of nested object properties."))
      .toBeInTheDocument();
    await userEvent.keyboard("4");

    // Advances immediately to card 2 and shows FIRe boost confirmation.
    await expect.element(screen.getByText("Excess property check")).toBeInTheDocument();
    await expect
      .element(screen.getByText("Shaky foundation: Structural assignability"))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("FIRe refreshed 2 underlying premises"))
      .toBeInTheDocument();

    // Reveal card 2 and grade 1 (Missed).
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("1");

    await expect.element(screen.getByText("Sprint complete")).toBeInTheDocument();
    expect(mockState.gradedCalls).toEqual([
      { propositionId: "p-top-1", grade: "instant" },
      { propositionId: "p-top-2", grade: "missed" },
    ]);

    // Repair button launches tutor only for the missed idea.
    const repairButton = screen.getByRole("button", { name: "Repair with tutor (1)" });
    await expect.element(repairButton).toBeInTheDocument();
    await act(async () => (repairButton.element() as HTMLButtonElement).click());
    expect(mockState.startPractice).toHaveBeenCalledWith(
      expect.objectContaining({ id: PROJECT_ID }),
      [
        {
          id: "p-top-2",
          name: "Excess property check",
          statement: "Fresh object literals reject unknown keys.",
        },
      ],
      "review",
    );
  });
});
