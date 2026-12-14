import { AuthOrchestrationReadScope } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useProjects } from "~/state/entities";
import { useEnvironments, type EnvironmentPresentation } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { MaterialFolder } from "./MaterialFolder";
import { SettingsPageContainer, SettingsSection, SettingsRow } from "./settingsLayout";

function StorageRow({ environment }: { environment: EnvironmentPresentation }) {
  const { environmentId, serverConfig, connection } = environment;
  const canRead = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const projects = useProjects();
  const [busy, setBusy] = useState(false);
  const read = useAtomQueryRunner(serverEnvironment.learningKnowledge, {
    refresh: true,
    label: "export learning data",
  });
  const exportData = async () => {
    if (!readEnvironmentScope(environmentId, AuthOrchestrationReadScope)) return;
    const result = await read({ environmentId, input: {} });
    if (
      result._tag !== "Success" ||
      !readEnvironmentScope(environmentId, AuthOrchestrationReadScope)
    )
      return;
    const goals = projects
      .filter((project) => project.environmentId === environmentId)
      .map(({ id, title }) => ({ id, title }));
    const json = JSON.stringify({ goals, ...result.value }, null, 2);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    link.download = "aprende.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return (
    <SettingsRow
      title={environment.label}
      description={
        <span className="break-all">
          {connection.phase !== "connected"
            ? "Reconnect to export your data."
            : !canRead
              ? "Reading learning data requires permission."
              : serverConfig?.keybindingsConfigPath.replace(/[/\\][^/\\]+$/, "")}
        </span>
      }
      control={
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !canRead || connection.phase !== "connected"}
          onClick={() => {
            setBusy(true);
            void exportData()
              .catch(() => toastManager.add({ type: "error", title: "Could not export your data" }))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? "Exporting…" : "Export JSON"}
        </Button>
      }
    />
  );
}

export function DataSettings() {
  const { environments } = useEnvironments();
  return (
    <SettingsPageContainer>
      <SettingsSection id="storage" title="Location and export">
        <p className="px-4 py-3 text-sm text-muted-foreground">
          Download your goals, session titles, ideas and review schedules from each machine.
          Conversations and files stay on that machine.
        </p>
        {environments.map((environment) => (
          <StorageRow key={environment.environmentId} environment={environment} />
        ))}
      </SettingsSection>
      <SettingsSection id="archive" title="Archived sessions">
        <SettingsRow
          title="Find or restore past sessions"
          control={
            <Button
              variant="outline"
              size="sm"
              render={<Link to="/history" search={{ archived: true }} />}
            >
              View archive
            </Button>
          }
        />
      </SettingsSection>
      <MaterialFolder />
    </SettingsPageContainer>
  );
}
