import {
  LEARNING_NOTEBOOK_GOAL_MAX_CHARS,
  type LearnerGoalKind,
  type LearningNotebookGoal,
  type LearningNotebookGoalPatch,
} from "@aprende/contracts";
import { useState } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { examState, GOAL_KIND_LABEL } from "./notebook.logic";

const FROM_PROFILE = "profile";

const isEmptyGoal = (goal: LearningNotebookGoal) =>
  goal.goalKind === undefined && goal.goalText === undefined && goal.examDate === undefined;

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
  "flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 text-sm sm:px-6";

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
  const save = async (patch: LearningNotebookGoalPatch) => {
    setSaving(true);
    const saved = await props.onSave(patch);
    setSaving(false);
    if (saved) setEditing(false);
  };

  if (editing)
    return (
      <GoalForm
        goal={goal}
        saving={saving}
        onSave={(patch) => void save(patch)}
        onCancel={() => setEditing(false)}
      />
    );
  if (isEmptyGoal(goal))
    return props.canEdit ? (
      <div className={STRIP_CLASS}>
        <Button size="xs" variant="ghost-muted" onClick={() => setEditing(true)}>
          Set a goal or exam date
        </Button>
      </div>
    ) : null;

  const passed =
    goal.examDate !== undefined && examState(goal.examDate, props.today).kind === "passed";
  return (
    <div className={STRIP_CLASS} role="group" aria-label="Notebook goal">
      {goal.goalText !== undefined ? (
        <span className="min-w-0 text-foreground">{goal.goalText}</span>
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
          <Button size="xs" variant="ghost-muted" onClick={() => setEditing(true)}>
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
  const kindLabel =
    goalKind === FROM_PROFILE ? "As in my profile" : GOAL_KIND_LABEL[goalKind as LearnerGoalKind];

  return (
    <form
      className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-6"
      aria-label="Notebook goal"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave({
          goalKind: goalKind === FROM_PROFILE ? null : (goalKind as LearnerGoalKind),
          goalText: goalText.trim() === "" ? null : goalText.trim(),
          examDate: examDate === "" ? null : examDate,
        });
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
      <div className="w-full sm:w-48">
        <Select
          value={goalKind}
          onValueChange={(next) => {
            if (typeof next === "string") setGoalKind(next);
          }}
        >
          <SelectTrigger size="sm" aria-label="What you're after">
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
      <label className="flex items-center gap-2 text-muted-foreground">
        Exam date
        <Input
          size="sm"
          type="date"
          value={examDate}
          onChange={(event) => setExamDate(event.target.value)}
        />
      </label>
      <span className="flex gap-1">
        <Button size="sm" type="submit" disabled={props.saving}>
          Save
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={props.onCancel}>
          Cancel
        </Button>
        {isEmptyGoal(goal) ? null : (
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
    </form>
  );
}
