import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AnswerOption } from "./answer-option";
import { MasteryTile, masteryLevelForPlanNode } from "./mastery-tile";

import "~/index.css";

it("lets the learner change a pick, then locks a checked option and names its outcome in words", async () => {
  const onPick = vi.fn();
  await using screen = await render(
    <>
      <AnswerOption keycap="A" state="picked" onClick={() => onPick("picked")}>
        3, 3, 3
      </AnswerOption>
      <AnswerOption keycap="B" state="right" onClick={() => onPick("right")}>
        0, 1, 2
      </AnswerOption>
      <AnswerOption keycap="C" state="miss" onClick={() => onPick("miss")}>
        2, 2, 2
      </AnswerOption>
    </>,
  );

  await userEvent.click(screen.getByRole("button", { name: "3, 3, 3 Your pick" }));
  expect(onPick.mock.calls).toEqual([["picked"]]);

  // A miss is never called wrong, and colour is not the only cue.
  await expect.element(screen.getByRole("button", { name: "0, 1, 2 Right" })).toBeDisabled();
  await expect.element(screen.getByRole("button", { name: "2, 2, 2 Your guess" })).toBeDisabled();
});

it("reads the step the learner is on as Now, and a shaky idea as one to repair", async () => {
  await using screen = await render(
    <>
      <MasteryTile idea="Closures" level={masteryLevelForPlanNode("shaky")} />
      <MasteryTile idea="Scope" level={masteryLevelForPlanNode("shaky", true)} />
      <MasteryTile idea="Hoisting" level={masteryLevelForPlanNode("verified")} />
    </>,
  );

  await expect.element(screen.getByRole("img", { name: "Closures: Needs repair" })).toBeVisible();
  await expect.element(screen.getByRole("img", { name: "Scope: Now" })).toBeVisible();
  await expect.element(screen.getByRole("img", { name: "Hoisting: Solid" })).toBeVisible();
});
