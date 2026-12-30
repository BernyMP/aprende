import type { EnvironmentId } from "@aprende/contracts";
import { isWindowsAbsolutePath } from "@aprende/shared/path";
import { useState } from "react";

import { useTheme } from "~/hooks/useTheme";
import { getLocalFileManagerName, isWindowsPlatform } from "~/lib/utils";
import { CommandPaletteContent } from "../CommandPaletteContent";
import { PierreEntryIcon } from "../chat/PierreEntryIcon";
import {
  getProjectFilePickerMatches,
  PROJECT_FILE_PICKER_RESULT_LIMIT,
} from "../files/ProjectFilePicker.logic";
import { useProjectFilePickerQuery } from "../files/projectFilesQueryState";
import {
  CommandDialog,
  CommandDialogPopup,
  CommandFooterAction,
  CommandItem,
  CommandList,
} from "../ui/command";
import { toastManager } from "../ui/toast";
import { ProjectFaviconThumbnail } from "./ProjectFaviconThumbnail";

function emptyMessage(query: string, error: string | null, isPending: boolean): string {
  if (error) return error;
  if (isPending) return query.trim() ? "Searching project files…" : "Indexing project files…";
  return query.trim() ? "No matching image files." : "No image files found.";
}
export function canPickExternalProjectFavicon(cwd: string, platform: string): boolean {
  return !isWindowsPlatform(platform) || isWindowsAbsolutePath(cwd);
}

export function ProjectFaviconPickerDialog(props: {
  readonly cwd: string;
  readonly environmentId: EnvironmentId;
  readonly onOpenChange: (open: boolean) => void;
  readonly onPickExternal?: () => Promise<string | null>;
  readonly onSelect: (path: string) => void;
  readonly open: boolean;
  readonly projectName: string;
}) {
  const [query, setQuery] = useState("");
  const [isPickingExternal, setIsPickingExternal] = useState(false);
  const result = useProjectFilePickerQuery(
    props.environmentId,
    props.cwd,
    query,
    PROJECT_FILE_PICKER_RESULT_LIMIT,
    { imageOnly: true },
  );
  const { resolvedTheme } = useTheme();
  const { onPickExternal: pickExternal, onSelect } = props;
  const fileManagerName = getLocalFileManagerName(
    typeof navigator === "undefined" ? "" : navigator.platform,
  );
  const items = getProjectFilePickerMatches(result.entries, result.matchedQuery).map((match) => ({
    kind: "action",
    value: `project-favicon:${match.path}`,
    searchTerms: [match.name, match.path],
    title: match.name,
    description: match.path,
    icon: (
      <ProjectFaviconThumbnail
        cwd={props.cwd}
        environmentId={props.environmentId}
        fallback={<PierreEntryIcon pathValue={match.path} kind="file" theme={resolvedTheme} />}
        path={match.path}
      />
    ),
    run: async () => onSelect(match.path),
  }));

  return (
    <CommandDialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open ? (
        <CommandDialogPopup
          aria-label="Choose project icon"
          className="overflow-hidden"
          onBackdropPointerDown={() => props.onOpenChange(false)}
        >
          <CommandPaletteContent
            aria-label="Choose project icon"
            autoHighlight="always"
            escapeLabel="Close"
            footerActionLabel="Select icon"
            footerTrailing={
              pickExternal ? (
                <CommandFooterAction
                  disabled={isPickingExternal}
                  onClick={() => {
                    setIsPickingExternal(true);
                    void pickExternal()
                      .then((path) => {
                        if (!path) return;
                        props.onOpenChange(false);
                        onSelect(path);
                      })
                      .catch((error: unknown) => {
                        toastManager.add({
                          type: "error",
                          title: "Could not open image picker",
                          description:
                            error instanceof Error ? error.message : "An error occurred.",
                        });
                      })
                      .finally(() => setIsPickingExternal(false));
                  }}
                >
                  {`Open in ${fileManagerName}`}
                </CommandFooterAction>
              ) : null
            }
            inputProps={{ placeholder: "Search image files…" }}
            mode="none"
            onValueChange={setQuery}
            panelSize="tall-list"
            testId="project-favicon-picker"
            value={query}
          >
            <CommandList>
              {items.map((item) => (
                <CommandItem
                  key={item.value}
                  value={item.value}
                  onClick={() => {
                    props.onOpenChange(false);
                    void item.run();
                  }}
                >
                  {item.icon}
                  <span className="truncate">{item.description}</span>
                </CommandItem>
              ))}
            </CommandList>
            {items.length === 0 ? (
              <p role="status" className="p-4 text-sm text-muted-foreground">
                {emptyMessage(query, result.error, result.isPending)}
              </p>
            ) : null}
          </CommandPaletteContent>
        </CommandDialogPopup>
      ) : null}
    </CommandDialog>
  );
}
