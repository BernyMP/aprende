import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { goalTitle } from "@aprende/client-runtime/state/projects";
import { AuthOrchestrationOperateScope } from "@aprende/contracts";
import { EllipsisIcon } from "lucide-react";
import { useState } from "react";

import { projectEnvironment } from "~/state/projects";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

type GoalChange = { readonly title: string } | { readonly archived: boolean };

/** Renames, archives or restores a goal. Archiving keeps its sessions, path and files. */
export function useChangeGoal() {
  const update = useAtomCommand(projectEnvironment.update, { label: "change your goal" });
  return async (project: EnvironmentProject, change: GoalChange) =>
    (
      await update({
        environmentId: project.environmentId,
        input: { projectId: project.id, ...change },
      })
    )._tag === "Success";
}

/** Whether this connection may change the goal. */
export const useCanChangeGoal = (project: EnvironmentProject) =>
  useEnvironmentScope(project.environmentId, AuthOrchestrationOperateScope) &&
  project.isScratch !== true;

/** A goal's title with its menu: rename in place, archive off Today, or restore. */
export function GoalTitle(props: { readonly project: EnvironmentProject }) {
  const { project } = props;
  const changeGoal = useChangeGoal();
  const canChange = useCanChangeGoal(project);
  const [renaming, setRenaming] = useState(false);
  const title = goalTitle(project);
  const archived = project.archivedAt != null;

  if (renaming)
    return (
      <TitleInput
        label="Goal title"
        initial={title}
        onDone={async (next) => {
          if (next !== null && next !== title) await changeGoal(project, { title: next });
          setRenaming(false);
        }}
      />
    );
  return (
    <>
      <span className="min-w-0 truncate font-medium text-foreground">{title}</span>
      {canChange ? (
        <Menu>
          <MenuTrigger
            render={
              <Button aria-label={`More for ${title}`} size="icon-xs" variant="ghost-muted" />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="start">
            <MenuItem onClick={() => setRenaming(true)}>Rename goal</MenuItem>
            <MenuItem onClick={() => void changeGoal(project, { archived: !archived })}>
              {archived ? "Restore to Today" : "Archive goal"}
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : null}
    </>
  );
}

/** On an archived goal's page: what archiving did, and the way back. */
export function ArchivedGoalNotice(props: { readonly project: EnvironmentProject }) {
  const changeGoal = useChangeGoal();
  const canChange = useCanChangeGoal(props.project);
  if (props.project.archivedAt == null) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 text-muted-foreground text-sm sm:px-6"
    >
      <span className="min-w-0 flex-1">
        Archived. It is off Today; its sessions, path and files are kept.
      </span>
      {canChange ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => void changeGoal(props.project, { archived: false })}
        >
          Restore to Today
        </Button>
      ) : null}
    </div>
  );
}

export function TitleInput(props: {
  readonly label: string;
  readonly initial: string;
  readonly onDone: (title: string | null) => void;
}) {
  const [value, setValue] = useState(props.initial);
  const finish = (save: boolean) => props.onDone(save && value.trim() ? value.trim() : null);
  return (
    <Input
      autoFocus
      aria-label={props.label}
      size="sm"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") finish(true);
        else if (event.key === "Escape") finish(false);
      }}
    />
  );
}
