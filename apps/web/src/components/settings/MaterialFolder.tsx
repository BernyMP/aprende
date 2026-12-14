import { scopeProjectRef } from "@aprende/client-runtime/environment";
import {
  findProjectByPath,
  inferProjectTitleFromPath,
} from "@aprende/client-runtime/state/projects";
import { AuthOrchestrationOperateScope } from "@aprende/contracts";
import {
  isHostPath,
  normalizeProjectPathForDispatch,
  resolvePastedPath,
} from "@aprende/shared/path";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { newProjectId } from "~/lib/utils";
import { useProjects, waitForProject } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentScope, readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { isElectron } from "~/env";
import { readLocalApi } from "~/localApi";
import { toastManager } from "../ui/toast";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SettingsSection } from "./settingsLayout";

export function MaterialFolder() {
  const environmentId = usePrimaryEnvironmentId();
  const canAdd = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const projects = useProjects();
  const create = useAtomCommand(projectEnvironment.create, { label: "open materials" });
  const update = useAtomCommand(projectEnvironment.update, { label: "restore materials" });
  const navigate = useNavigate();
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  if (!environmentId || !canAdd) return null;
  const workspaceRoot = normalizeProjectPathForDispatch(path.trim());
  const open = async () => {
    if (
      busy ||
      !isHostPath(workspaceRoot) ||
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
    )
      return;
    setBusy(true);
    try {
      const existing = findProjectByPath(
        projects.filter((p) => p.environmentId === environmentId),
        workspaceRoot,
      );
      const projectId = existing?.id ?? newProjectId();
      if (!existing) {
        const result = await create({
          environmentId,
          input: {
            projectId,
            workspaceRoot,
            title: inferProjectTitleFromPath(workspaceRoot),
            createWorkspaceRootIfMissing: false,
            defaultModelSelection: null,
          },
        });
        if (result._tag !== "Success") return;
        await waitForProject(scopeProjectRef(environmentId, projectId));
      } else if (existing.archivedAt) {
        const result = await update({ environmentId, input: { projectId, archived: false } });
        if (result._tag !== "Success") return;
      }
      await navigate({
        to: "/notebook/$environmentId/$projectId",
        params: { environmentId, projectId },
      });
    } catch (error) {
      toastManager.add({
        type: "error",
        title: "Could not open the folder",
        description: error instanceof Error ? error.message : "Try again.",
      });
    }
  };
  return (
    <SettingsSection id="materials" title="Study materials">
      <form
        className="flex flex-col gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void open().finally(() => setBusy(false));
        }}
      >
        <label htmlFor="material-path" className="text-sm">
          Open an existing folder as a goal. The tutor can work with files in this folder.
        </label>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Input
              id="material-path"
              placeholder="Full folder path"
              value={path}
              onChange={(e) => setPath(resolvePastedPath(path, e.target.value))}
            />
          </div>
          {isElectron ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={async () => {
                try {
                  const selected = await readLocalApi()?.dialogs.pickFolder();
                  if (selected) setPath(selected);
                } catch {
                  toastManager.add({ type: "error", title: "Could not open the folder picker" });
                }
              }}
            >
              Browse
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={busy || !isHostPath(workspaceRoot)}>
            Open folder
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}
