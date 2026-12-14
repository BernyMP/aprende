import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import type { LearningProposition } from "@aprende/contracts";
import { useState } from "react";

import { Button } from "../ui/button";
import { usePracticeSession } from "./usePracticeSession";

/** Starts a review of these ideas in the notebook, where the tutor's own review stays. */
export function ReviewButton(props: {
  readonly project: EnvironmentProject;
  readonly batch: ReadonlyArray<Pick<LearningProposition, "id" | "name" | "statement">>;
  readonly size: "xs" | "sm";
  readonly "aria-label"?: string;
  readonly children: string;
}) {
  const startPractice = usePracticeSession();
  const [starting, setStarting] = useState(false);
  return (
    <Button
      size={props.size}
      variant="press-outline"
      aria-label={starting ? undefined : props["aria-label"]}
      disabled={starting || props.batch.length === 0}
      onClick={async () => {
        setStarting(true);
        await startPractice(props.project, props.batch, "review");
        setStarting(false);
      }}
    >
      {starting ? "Starting…" : props.children}
    </Button>
  );
}
