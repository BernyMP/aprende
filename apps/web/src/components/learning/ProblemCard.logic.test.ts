import type { LearningProblemMatch } from "@aprende/contracts";
import { describe, expect, it } from "vite-plus/test";

import { matchFitsGrid, matchStepAfterPick, type MatchPick } from "./ProblemCard.logic";

const match = (options: ReadonlyArray<string>, prompts: ReadonlyArray<string>) =>
  ({
    options,
    items: prompts.map((prompt) => ({ prompt, answer: null, correct: null })),
  }) satisfies LearningProblemMatch;

describe("matchFitsGrid", () => {
  it.each([
    [
      "the OF/IN sort",
      match(
        ["OF the cloud", "IN the cloud"],
        [
          "A scale set adds VM instances when CPU load rises",
          "You browse your storage accounts in the Azure portal",
          "A Bicep template deploys a resource group with its network",
          "You list resources with an `az` command in a terminal",
          "Azure Monitor raises an alert when response time breaches a threshold",
          "A PowerShell script creates a new virtual machine",
        ],
      ),
      true,
    ],
    [
      "three services with long scenarios",
      match(
        ["Azure Arc", "Azure VMware Solution", "Azure Migrate"],
        [
          "A retailer keeps 200 servers on-premises and 50 in Google Cloud and wants one set of Azure Policy rules over all of them.",
          "A hospital on VMware vSphere must leave its datacenter in six months and keep its VMware tools.",
          "A bank wants its own datacenter's Kubernetes clusters to show up in the Azure portal.",
        ],
      ),
      false,
    ],
    ["four options", match(["A", "B", "C", "D"], ["x"]), false],
    ["a long option", match(["Short", "An option name far too long"], ["x"]), false],
    ["an option at the limit", match(["Short", "x".repeat(24)], ["x"]), true],
    ["an item at the limit", match(["A", "B"], ["x".repeat(90)]), true],
    ["an item past the limit", match(["A", "B"], ["x".repeat(91)]), false],
  ])("%s", (_name, problem, fits) => {
    expect(matchFitsGrid(problem)).toBe(fits);
  });
});

describe("matchStepAfterPick", () => {
  const _ = undefined;
  it.each<
    [string, number, boolean, ReadonlyArray<MatchPick | undefined>, number | "review", boolean]
  >([
    ["walks to the next item", 0, false, [0, _, _], 1, false],
    ["skips answered items", 0, false, [0, 1, _], 2, false],
    ["goes on after the item, not back to the first open one", 1, false, [_, 1, _], 2, false],
    ["wraps round to an item skipped earlier", 2, false, [0, _, 0], 1, false],
    ["goes from the last item to the review", 2, false, [0, 1, 0], "review", false],
    [
      "goes to the review once nothing is open, from any item",
      1,
      false,
      [0, 1, 0],
      "review",
      false,
    ],
    ["returns to the review after a change", 0, true, [1, 1, "dontKnow"], "review", false],
    ["finishes open items before returning", 0, true, [1, _, 0], 1, true],
  ])("%s", (_name, at, backToReview, picks, nextAt, nextBack) => {
    expect(matchStepAfterPick(at, backToReview, picks)).toEqual({
      at: nextAt,
      backToReview: nextBack,
    });
  });
});
