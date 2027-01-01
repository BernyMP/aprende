import type { EnvironmentProject } from "@aprende/client-runtime/state/shell";
import { goalTitle } from "@aprende/client-runtime/state/projects";
import type { LearningThreadState, ScopedThreadRef } from "@aprende/contracts";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, CalendarDaysIcon, CheckIcon, CopyIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";
import { useThreadShells } from "~/state/entities";
import { cn } from "~/lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { SignalArt } from "./SignalArt";
import { Kicker, SHEET_CLASS } from "./Folio";
import {
  applicationTitle,
  type LessonApplication,
  briefTutorText,
  nextReview,
  openLessonCard,
  shortDate,
  readableArithmetic,
  takeawayText,
} from "./lesson.logic";
import { sessionPath } from "./lessonMap.logic";
import { notebookLessons, notebookNextStep, type NotebookNextStep } from "./notebook.logic";
import { SubmittedWork } from "./ProblemCard";
import { SettledSequence } from "./SequenceStage";
import { useLearningThread } from "./useLearningThread";
import { useNotebook } from "./useNotebook";
import { useStartLesson } from "./useStartLesson";

const focusOnMount = (node: HTMLElement | null) => {
  // A delayed verdict should never move focus out of a question the learner is typing.
  if (!document.activeElement || document.activeElement === document.body)
    node?.focus({ preventScroll: true });
};

interface SessionProps {
  readonly threadRef: ScopedThreadRef;
  readonly project: EnvironmentProject | null;
}

/** Pausing is always available, including before the tutor has created a plan. */
export function SessionWrapUp(props: SessionProps & { readonly onKeepGoing: () => void }) {
  const state = useLearningThread(props.threadRef);
  const notebook = useNotebook(props.threadRef.environmentId, props.project?.id ?? null);
  const path = sessionPath(state, notebook);
  const pending = openLessonCard(state);
  const here = path.here;
  const title =
    here?.kind === "step"
      ? here.step.title
      : (state?.topic?.title ?? (props.project ? goalTitle(props.project) : "This lesson"));
  const last = state?.problems.findLast((item) => item.status === "concluded");
  const sequence = state?.sequences?.findLast(
    (item) => item.status === "completed" && item.results,
  );
  const recentRun =
    sequence?.completedAt &&
    (!last?.conclusion || sequence.completedAt > last.conclusion.concludedAt)
      ? sequence
      : null;
  const task =
    pending?.tool === "ask_question"
      ? pending.card.prompt
      : pending?.tool === "pose_problem"
        ? pending.card.statement
        : pending?.tool === "run_sequence"
          ? pending.card.title
          : null;

  return (
    <section
      aria-label="Wrap-up"
      className={cn(SHEET_CLASS, "mx-auto my-4 flex max-w-2xl flex-col gap-5 p-5 sm:p-8")}
    >
      <Kicker className="text-info">Pause here</Kicker>
      <h2 className="type-display text-display-md text-balance wrap-anywhere">{title}</h2>
      {task ? (
        <div className="flex flex-col gap-1.5 border-s-2 border-s-primary/40 ps-4">
          <p className="font-semibold text-emphasis">Pick up here</p>
          <div className="line-clamp-4">
            <ChatMarkdown text={task} cwd={undefined} />
          </div>
        </div>
      ) : recentRun?.results ? (
        <p>
          {recentRun.title} · {recentRun.results.filter((beat) => beat.passed).length} of{" "}
          {recentRun.beats.length} right
        </p>
      ) : last?.conclusion ? (
        <ChatMarkdown text={readableArithmetic(last.conclusion.verdict)} cwd={undefined} />
      ) : null}
      <p className="text-sm leading-relaxed text-muted-foreground">
        You can return to this lesson from Home or History.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" variant="press" render={<Link to="/" />} ref={focusOnMount}>
          Back home
        </Button>
        <Button size="lg" variant="ghost" onClick={props.onKeepGoing}>
          Keep going
        </Button>
      </div>
    </section>
  );
}

export interface ApplicationProps extends SessionProps {
  readonly state: LearningThreadState;
  readonly application: LessonApplication;
  readonly cue: string | null;
  readonly finishing: boolean;
  readonly markdownCwd: string | undefined;
  readonly onPractice: (() => Promise<void>) | undefined;
}

/** Only mounted for the actual, independent application at the end of a turn. The work and
 * feedback come from the record and require no extra model call, even when reopened later. */
export function ApplicationResult(props: ApplicationProps) {
  const { application, state, project, threadRef, markdownCwd } = props;
  const problem = "beats" in application ? null : application;
  const notebook = useNotebook(threadRef.environmentId, project?.id ?? null);
  const threads = useThreadShells();
  const [copied, setCopied] = useState<"ready" | "done" | "failed">("ready");
  const [practice, setPractice] = useState<"ready" | "starting" | "failed">("ready");
  const title =
    applicationTitle(state, application) ?? (project ? goalTitle(project) : "Your solution");
  const next =
    project &&
    notebook &&
    notebookNextStep({
      topics: notebook.outline.topics,
      hasProposal: notebook.proposal !== null,
      ...notebookLessons(threads, {
        environmentId: project.environmentId,
        projectId: project.id,
        links: notebook.lessons,
      }),
    });
  const review = nextReview(state.ideas);
  const cue = briefTutorText(props.cue ?? state.fieldGuide?.invariants[0] ?? "").text || null;
  const again = async () => {
    if (practice === "starting" || !props.onPractice) return;
    setPractice("starting");
    try {
      await props.onPractice();
    } catch {
      setPractice("failed");
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(takeawayText({ title, application, cue }));
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };
  return (
    <section
      aria-label="Applied independently"
      className={cn(SHEET_CLASS, "flex min-w-0 flex-col gap-3.5 p-4 sm:gap-4 sm:p-6")}
    >
      <div className="flex items-center justify-between gap-5">
        <div className="flex min-w-0 flex-col gap-2">
          <Kicker className="flex items-center gap-2 text-correct">
            <CheckIcon aria-hidden className="size-4" strokeWidth={3} />{" "}
            {problem ? "You did it on your own" : "Step verified"}
          </Kicker>
          <h2 className="type-display text-display-sm text-balance wrap-anywhere sm:text-4xl">
            {title}
          </h2>
        </div>
        <SignalArt className="w-32 shrink-0 text-foreground max-sm:hidden" />
      </div>
      {"beats" in application && (
        <SettledSequence sequence={application} markdownCwd={markdownCwd} embedded />
      )}
      {problem &&
        ((problem.critique || problem.faded || problem.match) && problem.modelSolution ? (
          <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/50 px-4 py-3">
            <Kicker>Why</Kicker>
            <ChatMarkdown text={readableArithmetic(problem.modelSolution)} cwd={markdownCwd} />
          </div>
        ) : (
          problem.conclusion && (
            <ChatMarkdown
              text={readableArithmetic(problem.conclusion.verdict)}
              cwd={markdownCwd}
              className="text-base leading-relaxed"
            />
          )
        ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" variant="press" render={<Link to="/" />} ref={focusOnMount}>
          Back home
        </Button>
        {props.onPractice && (
          <Button
            size="lg"
            variant="press-outline"
            disabled={practice === "starting"}
            onClick={() => void again()}
          >
            <RotateCcwIcon className="max-sm:hidden" aria-hidden />{" "}
            {practice === "starting" ? "Starting…" : "Try another"}
          </Button>
        )}
        {practice === "failed" && (
          <p className="basis-full text-sm text-destructive" role="alert">
            Couldn’t start another task. Try again.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-y border-border/65 py-2">
        {problem && (
          <details
            className="min-w-0 open:basis-full"
            onToggle={(event) => {
              if (event.currentTarget.open)
                event.currentTarget.scrollIntoView({ block: "nearest" });
            }}
          >
            <summary className="cursor-pointer rounded py-2 text-sm font-semibold hover:underline">
              See your solution
            </summary>
            <div className="flex min-w-0 flex-col gap-3 pt-2 pb-3 text-sm">
              <SubmittedWork
                problem={problem}
                markdownCwd={markdownCwd}
                environmentId={threadRef.environmentId}
                onImageExpand={undefined}
              />
              <Kicker>The challenge</Kicker>
              <ChatMarkdown text={readableArithmetic(problem.statement)} cwd={markdownCwd} />
            </div>
          </details>
        )}
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={props.finishing}
          onClick={() => void copy()}
        >
          {copied === "done" ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          <span aria-live="polite">{copied === "done" ? "Copied" : "Copy takeaway"}</span>
        </Button>
        {copied === "failed" && (
          <p role="alert" className="w-full text-sm text-destructive">
            Clipboard unavailable. Select the text to copy it.
          </p>
        )}
      </div>
      {props.finishing ? (
        <p
          role="status"
          className="flex min-h-12 items-center gap-2 rounded-lg bg-info/8 px-4 py-3 text-sm text-muted-foreground"
        >
          <span className="size-1.5 rounded-xs bg-logo-spark" aria-hidden />
          Finishing your takeaway…
        </p>
      ) : (
        cue &&
        cue.trim() !== problem?.conclusion?.verdict.trim() && (
          <div className="rounded-lg bg-info/8 px-4 py-3">
            <Kicker className="mb-1.5 text-info">Take it with you</Kicker>
            <ChatMarkdown
              text={readableArithmetic(cue)}
              cwd={markdownCwd}
              className="text-base leading-relaxed"
            />
          </div>
        )
      )}
      {review && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CalendarDaysIcon className="size-4 shrink-0" aria-hidden />
          {review.due ? "Ready for review" : `Next review · ${shortDate(review.dueAt)}`}
          {review.name && <span className="truncate">· {review.name}</span>}
        </p>
      )}
      {!props.finishing && project && next && (
        <NextLesson project={project} step={next} currentId={threadRef.threadId} />
      )}
    </section>
  );
}

function NextLesson(props: {
  readonly project: EnvironmentProject;
  readonly step: NotebookNextStep;
  readonly currentId: string;
}) {
  const { project, step } = props;
  const startLesson = useStartLesson();
  const [starting, setStarting] = useState(false);
  if (step.kind === "start") {
    return (
      <Button
        size="sm-multiline"
        className="max-w-full self-start text-start"
        variant="ghost-muted"
        disabled={starting}
        onClick={async () => {
          setStarting(true);
          await startLesson(project, step.topic).finally(() => setStarting(false));
        }}
      >
        {starting ? "Starting…" : `Next · ${step.topic.title}`} <ArrowRightIcon aria-hidden />
      </Button>
    );
  }
  if (step.kind === "resume" && step.topic && step.lesson.id !== props.currentId) {
    return (
      <Button
        size="sm-multiline"
        className="max-w-full self-start text-start"
        variant="ghost-muted"
        render={
          <Link
            to="/$environmentId/$threadId"
            params={{ environmentId: project.environmentId, threadId: step.lesson.id }}
          />
        }
      >
        Continue · {step.topic.title} <ArrowRightIcon aria-hidden />
      </Button>
    );
  }
  return null;
}
