import { workspaceAreaProps } from "../lib/workspaceFocus";
import { MessageSquareDashedIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";

import { enterDelay, Kicker, TutorStatusLine } from "./learning/Folio";
import { useNewNotebook } from "./learning/useNewNotebook";
import { isElectron } from "../env";
import { useScratchProject } from "../hooks/useScratchProject";
import { usePrimaryEnvironmentId } from "../state/environments";
import { Button } from "./ui/button";
import { SidebarInset } from "./ui/sidebar";
import { WorkspacePageHeader } from "./WorkspacePageHeader";

/** The home page before the learner has anything; `chrome` adds what the home page offers. */
export function NoProjectsHero(props: {
  readonly chrome?: { readonly actions: ReactNode; readonly footer: ReactNode };
}) {
  const contentArea = workspaceAreaProps("home", 1, "Home");
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { scratchEnvironmentId, startScratchThread } = useScratchProject();
  const newNotebook = useNewNotebook();
  const scratchTargetEnvironmentId = scratchEnvironmentId(primaryEnvironmentId);

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        {/* The desktop window only moves where CSS opts in, so keep a titlebar strip. */}
        {isElectron || props.chrome ? (
          <WorkspacePageHeader electron={isElectron}>{props.chrome?.actions}</WorkspacePageHeader>
        ) : null}
        <div className="scrollbar-gutter-both flex min-h-0 flex-1 items-center overflow-y-auto">
          <section
            aria-labelledby="first-run-heading"
            className="mx-auto flex w-full max-w-2xl flex-col items-start gap-5 px-6 py-12 sm:px-10"
          >
            <Kicker className="animate-enter">Learn anything hard, one step at a time</Kicker>
            <h1
              id="first-run-heading"
              className="type-display animate-enter text-balance text-display-lg text-foreground sm:text-display-xl"
              style={enterDelay(1)}
            >
              What would you like to <em>learn</em> first?
            </h1>
            <p
              className="max-w-prose animate-enter text-muted-foreground text-pretty"
              style={enterDelay(2)}
            >
              {scratchTargetEnvironmentId === null
                ? "Create a notebook for a subject. Your tutor drafts a path with you and opens with one quick guess."
                : "Create a notebook for a subject, or just ask a question. Your tutor drafts a path with you and opens with one quick guess."}
            </p>
            <div
              className="mt-2 flex animate-enter flex-wrap items-center gap-3"
              style={enterDelay(3)}
            >
              <Button size="hero" variant="press" onClick={() => void newNotebook()}>
                <PlusIcon />
                New notebook
              </Button>
              {scratchTargetEnvironmentId === null ? null : (
                <Button
                  size="hero"
                  variant="press-outline"
                  onClick={() => void startScratchThread(scratchTargetEnvironmentId)}
                >
                  <MessageSquareDashedIcon />
                  Ask a quick question
                </Button>
              )}
            </div>
            <div className="mt-2 animate-enter" style={enterDelay(4)}>
              <TutorStatusLine />
            </div>
          </section>
        </div>
        {props.chrome?.footer}
      </div>
    </SidebarInset>
  );
}
