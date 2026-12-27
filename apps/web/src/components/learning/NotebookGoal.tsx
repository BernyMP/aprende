import {
  isEmptyNotebookGoal,
  LEARNING_NOTEBOOK_GOAL_MAX_CHARS,
  type LearnerGoalKind,
  type LearningNotebookGoal,
  type LearningNotebookGoalPatch,
} from "@aprende/contracts";
import { useId, useState } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { examState, GOAL_KIND_LABEL } from "./notebook.logic";

const FROM_PROFILE = "profile";

const longDate = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year!, month! - 1, day!).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

function examText(examDate: string, today: string) {
  const exam = examState(examDate, today);
  switch (exam.kind) {
    case "upcoming":
      return `Exam on ${longDate(examDate)} · ${exam.daysLeft} ${exam.daysLeft === 1 ? "day" : "days"} left`;
    case "today":
      return "Exam today";
    case "passed":
      return `Exam passed (${longDate(examDate)})`;
  }
}

const STRIP_CLASS =
  "flex flex-wrap items-center gap-x-3 gap-y-1 text-sm leading-relaxed text-muted-foreground wrap-anywhere";

/** The notebook's goal and exam date, as the learner or the tutor saved them. */
export function NotebookGoalStrip(props: {
  readonly goal: LearningNotebookGoal;
  /** The learner's calendar day, YYYY-MM-DD. */
  readonly today: string;
  readonly canEdit: boolean;
  readonly onSave: (patch: LearningNotebookGoalPatch) => Promise<boolean>;
}) {
  const { goal } = props;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  // Closing the form puts focus back on the button that opened it, once: a later remount, such as
  // the tutor saving a goal, must not take focus.
  const [closedForm, setClosedForm] = useState(false);
  const close = () => {
    setEditing(false);
    setClosedForm(true);
  };
  const save = async (patch: LearningNotebookGoalPatch) => {
    setSaving(true);
    const saved = await props.onSave(patch);
    setSaving(false);
    if (saved && editing) close();
  };

  if (editing)
    return (
      <GoalForm goal={goal} saving={saving} onSave={(patch) => void save(patch)} onCancel={close} />
    );
  if (isEmptyNotebookGoal(goal))
    return props.canEdit ? (
      <div className={STRIP_CLASS}>
        {/* Lines the label up with the page title above, past the button's padding. */}
        <span className="-ms-[calc(--spacing(2)-1px)]">
          <Button
            size="xs"
            variant="ghost-muted"
            autoFocus={closedForm}
            onBlur={() => setClosedForm(false)}
            onClick={() => setEditing(true)}
          >
            Set a goal or exam date
          </Button>
        </span>
      </div>
    ) : null;

  const passed =
    goal.examDate !== undefined && examState(goal.examDate, props.today).kind === "passed";
  return (
    <div className={STRIP_CLASS} role="group" aria-label="Your goal">
      {goal.goalText !== undefined ? (
        <span className="min-w-0 font-reading text-base">{goal.goalText}</span>
      ) : null}
      {goal.goalKind !== undefined ? (
        <span className="text-muted-foreground">{GOAL_KIND_LABEL[goal.goalKind]}</span>
      ) : null}
      {goal.examDate !== undefined ? (
        <span className={passed ? "text-muted-foreground" : "text-foreground"}>
          {examText(goal.examDate, props.today)}
        </span>
      ) : null}
      {props.canEdit ? (
        <span className="ms-auto flex gap-1">
          {passed ? (
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={saving}
              onClick={() => void save({ examDate: null })}
            >
              Clear exam date
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="ghost-muted"
            autoFocus={closedForm}
            onBlur={() => setClosedForm(false)}
            onClick={() => setEditing(true)}
          >
            {passed ? "Update" : "Edit"}
          </Button>
        </span>
      ) : null}
    </div>
  );
}

function GoalForm(props: {
  readonly goal: LearningNotebookGoal;
  readonly saving: boolean;
  readonly onSave: (patch: LearningNotebookGoalPatch) => void;
  readonly onCancel: () => void;
}) {
  const { goal } = props;
  const [goalKind, setGoalKind] = useState<string>(goal.goalKind ?? FROM_PROFILE);
  const [goalText, setGoalText] = useState(goal.goalText ?? "");
  const [examDate, setExamDate] = useState(goal.examDate ?? "");
  const [halfDate, setHalfDate] = useState(false);
  const kindId = useId();
  const dateErrorId = useId();
  const kindLabel =
    goalKind === FROM_PROFILE ? "As in my profile" : GOAL_KIND_LABEL[goalKind as LearnerGoalKind];

  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-4 text-sm"
      aria-label="Your goal"
      noValidate
      onKeyDown={(event) => {
        // The kind's list renders in a portal; its own Escape only closes the list.
        if (
          event.key === "Escape" &&
          !event.nativeEvent.isComposing &&
          // WebKit ends a composition with a keydown that is no longer composing.
          event.nativeEvent.keyCode !== 229 &&
          event.currentTarget.contains(event.target as Node)
        )
          props.onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        // A date typed only in part reads as empty, which would clear the saved one.
        const dateInput = event.currentTarget.elements.namedItem("examDate");
        if (dateInput instanceof HTMLInputElement && dateInput.validity.badInput) {
          setHalfDate(true);
          return;
        }
        const next = {
          goalKind: goalKind === FROM_PROFILE ? null : (goalKind as LearnerGoalKind),
          goalText: goalText.trim() === "" ? null : goalText.trim(),
          examDate: examDate === "" ? null : examDate,
        };
        const patch: LearningNotebookGoalPatch = {
          ...(next.goalKind === (goal.goalKind ?? null) ? {} : { goalKind: next.goalKind }),
          ...(next.goalText === (goal.goalText ?? null) ? {} : { goalText: next.goalText }),
          ...(next.examDate === (goal.examDate ?? null) ? {} : { examDate: next.examDate }),
        };
        if (Object.keys(patch).length === 0) props.onCancel();
        else props.onSave(patch);
      }}
    >
      <div className="min-w-48 flex-1">
        <Input
          aria-label="Goal"
          autoFocus
          maxLength={LEARNING_NOTEBOOK_GOAL_MAX_CHARS}
          placeholder="Your goal, in your words"
          size="sm"
          value={goalText}
          onChange={(event) => setGoalText(event.target.value)}
        />
      </div>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <label htmlFor={kindId} className="whitespace-nowrap text-muted-foreground">
          What it is for
        </label>
        <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
          <Select
            value={goalKind}
            onValueChange={(next) => {
              if (typeof next === "string") setGoalKind(next);
            }}
          >
            <SelectTrigger id={kindId} size="sm">
              <SelectValue>{kindLabel}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="start" alignItemWithTrigger={false}>
              <SelectItem hideIndicator value={FROM_PROFILE}>
                As in my profile
              </SelectItem>
              {Object.entries(GOAL_KIND_LABEL).map(([kind, label]) => (
                <SelectItem key={kind} hideIndicator value={kind}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      </div>
      <label className="flex items-center gap-2 whitespace-nowrap text-muted-foreground">
        Exam date
        <Input
          name="examDate"
          size="sm"
          type="date"
          aria-invalid={halfDate || undefined}
          aria-describedby={halfDate ? dateErrorId : undefined}
          value={examDate}
          onChange={(event) => {
            setExamDate(event.target.value);
            setHalfDate(false);
          }}
          // Clearing a half-typed date leaves the value empty, so no change event comes.
          onKeyDown={() => setHalfDate(false)}
        />
      </label>
      <span className="flex gap-1">
        <Button size="sm" type="submit" disabled={props.saving}>
          Save
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={props.onCancel}>
          Cancel
        </Button>
        {isEmptyNotebookGoal(goal) ? null : (
          <Button
            size="sm"
            type="button"
            variant="ghost"
            disabled={props.saving}
            onClick={() => props.onSave({ goalKind: null, goalText: null, examDate: null })}
          >
            Clear all
          </Button>
        )}
      </span>
      {halfDate ? (
        <p id={dateErrorId} className="basis-full text-destructive" role="alert">
          Finish the exam date or clear it.
        </p>
      ) : null}
    </form>
  );
}
