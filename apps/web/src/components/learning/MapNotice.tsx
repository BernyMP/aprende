import type { EnvironmentId, LearningNotebook } from "@aprende/contracts";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { describeOutlineOp } from "./notebook.logic";
import { reportNotebookResult } from "./useNotebook";

/** One line about the tutor's latest path change, and the one thing the learner can do about it. */
export interface MapNoticeView {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  readonly action: { readonly label: string; readonly run: () => Promise<boolean> };
  readonly dismiss: { readonly label: string; readonly run: () => Promise<boolean> };
}

const KEPT_CHANGES_KEY = "aprende:kept-map-changes";
const KeptChanges = Schema.Record(Schema.String, Schema.String);

/**
 * The tutor's latest path change as a notice. The server keeps a change undoable until the path
 * changes again, so keeping one is remembered here, per goal, or the notice would never leave.
 * A goal's first path gets no notice: undoing it would only empty the goal.
 */
export function useMapNotice(
  environmentId: EnvironmentId,
  notebook: LearningNotebook | null,
): MapNoticeView | null {
  const resolve = useAtomCommand(serverEnvironment.resolveOutlineProposal, {
    label: "change your path",
    reportFailure: false,
  });
  const undo = useAtomCommand(serverEnvironment.undoMapChange, {
    label: "undo the path change",
    reportFailure: false,
  });
  const [kept, setKept] = useLocalStorage(KEPT_CHANGES_KEY, {}, KeptChanges);
  if (notebook === null) return null;
  const change = notebook.mapChange ?? null;
  if (change !== null && !change.first && kept[change.projectId] !== change.changedAt) {
    const { projectId, changedAt } = change;
    return {
      key: changedAt,
      title: "Path updated",
      detail: change.reason.trim() || "Your tutor changed your path.",
      action: {
        label: "Undo",
        run: async () =>
          reportNotebookResult(
            await undo({ environmentId, input: { projectId, changedAt } }),
            "Could not undo the change",
          ),
      },
      dismiss: {
        label: "Keep it",
        run: () => {
          setKept((current) => ({ ...current, [projectId]: changedAt }));
          return Promise.resolve(true);
        },
      },
    };
  }
  const proposal = notebook.proposal;
  if (proposal === null || proposal.status !== "pending") return null;
  const titles = new Map(notebook.outline.topics.map((topic) => [topic.id, topic.title]));
  const decide = async (accept: boolean) =>
    reportNotebookResult(
      await resolve({ environmentId, input: { proposalId: proposal.id, accept } }),
      "Could not change your path",
    );
  return {
    key: proposal.id,
    title: "Path change suggested",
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
