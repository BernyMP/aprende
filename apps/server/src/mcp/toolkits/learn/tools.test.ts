import { expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import { Tool } from "effect/ai";

import { LearnToolkit } from "./tools.ts";

const tool = LearnToolkit.tools.pose_problem;
const decode = Schema.decodeUnknownSync(tool.parametersSchema);

it("drops a canvas from pose_problem, so a tutor cannot pose a canvas problem", () => {
  // McpServer ignores unknown arguments of a tool that is not strict.
  expect(Tool.getStrictMode(tool)).not.toBe(true);
  const decoded = decode({
    mode: "compose",
    statement: "Draw the request path.",
    targets: ["caching"],
    modelSolution: "Client, cache, server.",
    hints: ["Where does a read stop first?"],
    canvas: { background: "blank", elements: [] },
  });
  expect(decoded).not.toHaveProperty("canvas");
});
