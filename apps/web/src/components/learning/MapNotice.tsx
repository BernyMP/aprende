import type { EnvironmentId, LearningNotebook } from "@aprende/contracts";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { describeOutlineOp } from "./notebook.logic";
import { reportNotebookResult } from "./useNotebook";

/** One line about the tutor's latest map change, and the one thing the learner can do about it. */
export interface MapNoticeView {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  readonly action: { readonly label: string; readonly run: () => Promise<boolean> };
  readonly dismiss: { readonly label: string; readonly run: () => Promise<boolean> };
}

/**
 * The adapter between the notebook's map-change data and the notice. Today the server still
 * holds a tutor's change as a pending proposal; once map changes auto-apply, this reads the
 * applied change and offers Undo instead, and the notice itself stays the same.
 */
export function useMapNotice(
  environmentId: EnvironmentId,
  notebook: LearningNotebook | null,
): MapNoticeView | null {
  const resolve = useAtomCommand(serverEnvironment.resolveOutlineProposal, {
    label: "change your map",
    reportFailure: false,
  });
  const proposal = notebook?.proposal ?? null;
  if (notebook === null || proposal === null || proposal.status !== "pending") return null;
  const titles = new Map(notebook.outline.topics.map((topic) => [topic.id, topic.title]));
  const decide = async (accept: boolean) =>
    reportNotebookResult(
      await resolve({ environmentId, input: { proposalId: proposal.id, accept } }),
      "Could not change your map",
    );
  return {
    key: proposal.id,
    title: "Map change suggested",
    detail:
      proposal.reason.trim() || proposal.ops.map((op) => describeOutlineOp(op, titles)).join(" · "),
    action: { label: "Apply", run: () => decide(true) },
    dismiss: { label: "Not now", run: () => decide(false) },
  };
}

export function MapNotice(props: { readonly notice: MapNoticeView }) {
  const { notice } = props;
  const [pending, setPending] = useState(false);
  const run = async (command: () => Promise<boolean>) => {
    setPending(true);
    await command();
    setPending(false);
  };
  return (
    <div
      role="status"
      aria-label={notice.title}
      className="flex flex-col gap-2 rounded-xl border border-info/40 bg-info/8 px-3 py-2.5 text-xs"
    >
      <p className="font-medium text-foreground">{notice.title}</p>
      <p className="text-muted-foreground leading-relaxed wrap-anywhere">{notice.detail}</p>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="xs"
          variant="outline"
          disabled={pending}
          onClick={() => run(notice.action.run)}
        >
          {notice.action.label}
        </Button>
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={pending}
          onClick={() => run(notice.dismiss.run)}
        >
          {notice.dismiss.label}
        </Button>
      </div>
    </div>
  );
}
