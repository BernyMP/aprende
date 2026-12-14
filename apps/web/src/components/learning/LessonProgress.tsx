import type { ProjectId, ScopedThreadRef } from "@aprende/contracts";

import { Button } from "../ui/button";
import { MasteryTile } from "../ui/mastery-tile";
import { PATH_TILE, pathPlaceLabel } from "./lessonMap.logic";
import { useSessionPath } from "./useSessionPath";

// A long path's tiles would crowd the title out of the header.
const MAX_TILES = 12;

/** The session's place on its path, in the words Home and the path beside it use, and the way out. */
export function LessonProgress(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
  readonly onWrapUp: (() => void) | undefined;
}) {
  const { state, path } = useSessionPath(props.threadRef, props.projectId);
  if (state === null) return null;
  const started = state.questions.length > 0 || state.problems.length > 0;
  const tiles =
    path.place?.kind === "topic"
      ? path.topics.map((topic) => ({
          id: topic.id,
          level: topic.current ? ("now" as const) : PATH_TILE[topic.state],
        }))
      : path.steps.map((step) => ({
          id: step.id,
          level: step.current ? ("now" as const) : step.state,
        }));
  if (path.place === null && !started) return null;
  return (
    <div
      data-lesson-progress
      className="flex shrink-0 items-center gap-3 text-muted-foreground text-xs"
    >
      {path.place === null ? null : (
        <>
          {tiles.length > MAX_TILES ? null : (
            <span aria-hidden className="hidden items-center gap-1 md:flex">
              {tiles.map((tile) => (
                <MasteryTile key={tile.id} level={tile.level} />
              ))}
            </span>
          )}
          {/* A narrow header keeps its room for the title; the step and the path say the place. */}
          <span className="font-medium tabular-nums whitespace-nowrap max-sm:hidden">
            {pathPlaceLabel(path.place)}
          </span>
        </>
      )}
      {started && props.onWrapUp ? (
        <Button size="xs" variant="outline" onClick={props.onWrapUp}>
          Wrap up
        </Button>
      ) : null}
    </div>
  );
}
