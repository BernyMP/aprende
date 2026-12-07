import type { EnvironmentId, LearningOutlineProposal } from "@aprende/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { describeOutlineOp } from "./notebook.logic";
import { reportNotebookResult, useNotebook } from "./useNotebook";
import { SHEET_CLASS } from "./Folio";

const OUTCOME: Record<Exclude<LearningOutlineProposal["status"], "pending">, string> = {
  accepted: "Applied to your outline.",
  dismissed: "Dismissed.",
  replaced: "Replaced by a newer suggestion.",
};

/** The tutor's suggested outline change. It applies only when the learner accepts it. */
export function OutlineProposalCard(props: {
  readonly proposal: LearningOutlineProposal;
  readonly environmentId: EnvironmentId;
  /**
   * The session showing the card; none on the notebook page. A `setup` session has no plan, so
   * accepting a first outline there opens the notebook, where its lessons start.
   */
  readonly session?: "setup" | "lesson";
}) {
  const { proposal } = props;
  const navigate = useNavigate();
  const notebook = useNotebook(props.environmentId, proposal.projectId);
  const resolve = useAtomCommand(serverEnvironment.resolveOutlineProposal, {
    label: "change your outline",
    reportFailure: false,
  });
  const [pending, setPending] = useState(false);
  // Accepted here and on the way to the notebook: the card holds still until the page changes.
  const [opening, setOpening] = useState(false);
  const titles = new Map((notebook?.outline.topics ?? []).map((topic) => [topic.id, topic.title]));
  const first =
    opening ||
    (proposal.status === "pending" &&
      notebook?.outline.topics.length === 0 &&
      proposal.ops.every((op) => op.type === "add"));

  const opensNotebook = props.session === "setup" && first;
  const notebookParams = { environmentId: props.environmentId, projectId: proposal.projectId };

  const decide = async (accept: boolean) => {
    setPending(true);
    setOpening(accept && opensNotebook);
    const applied = reportNotebookResult(
      await resolve({
        environmentId: props.environmentId,
        input: { proposalId: proposal.id, accept },
      }),
      "Could not change your outline",
    );
    if (applied && accept && opensNotebook) {
      const opened = await navigate({
        to: "/notebook/$environmentId/$projectId",
        params: notebookParams,
        viewTransition: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      }).then(
        () => true,
        () => false,
      );
      // No reset once it opens: the card leaves with the page, and a reset would redraw it mid-fade.
      if (opened) return;
    }
    setOpening(false);
    setPending(false);
  };

  return (
    <section
      className={cn(
        SHEET_CLASS,
        "px-5 py-4 text-sm sm:px-6 sm:py-5",
        proposal.status === "replaced" && "opacity-60",
      )}
      aria-label="Suggested outline change"
    >
      <p className="mb-2 font-semibold font-ui text-kicker text-muted-foreground uppercase">
        {first ? "A first outline for this notebook" : "Suggested outline change"}
      </p>
      <p>{proposal.reason}</p>
      {first ? (
        <ol className="mt-2 list-decimal pl-5">
          {proposal.ops.map((op) =>
            op.type === "add" ? <li key={JSON.stringify(op)}>{op.title}</li> : null,
          )}
        </ol>
      ) : (
        <ul className="mt-2 flex flex-col gap-0.5 text-muted-foreground">
          {proposal.ops.map((op) => (
            <li key={JSON.stringify(op)}>{describeOutlineOp(op, titles)}</li>
          ))}
        </ul>
      )}
      {proposal.status === "pending" || opening ? (
        <div className="mt-3 flex gap-2">
          <Button size="sm" disabled={pending} onClick={() => void decide(true)}>
            {opensNotebook ? "Accept and open notebook" : "Accept"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => void decide(false)}>
            Dismiss
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-muted-foreground">
          {OUTCOME[proposal.status]}
          {props.session !== undefined && proposal.status === "accepted" ? (
            <>
              {" "}
              <Link
                className="text-foreground underline underline-offset-2"
                to="/notebook/$environmentId/$projectId"
                params={notebookParams}
              >
                Open notebook
              </Link>
            </>
          ) : null}
          {props.session === "setup" && proposal.status === "dismissed"
            ? " Tell the tutor what to change, or add topics in your notebook."
            : null}
        </p>
      )}
    </section>
  );
}
