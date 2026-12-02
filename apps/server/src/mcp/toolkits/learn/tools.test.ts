import { expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import { LearnToolkit } from "./tools.ts";

const tool = LearnToolkit.tools.pose_problem;
// McpHttpServer registers each tool with its JSON codec.
const decode = Schema.decodeUnknownSync(Schema.toCodecJson(tool.parametersSchema));

it("decodes a posed canvas from pose_problem's arguments", () => {
  const canvas = {
    background: "axes",
    axes: { xLabel: "t (s)", xMin: 0, xMax: 10 },
    elements: [
      { id: "cache", kind: "box", label: "Cache", x: 2, y: 3, w: 4, h: 2, fixed: true },
      { id: "retry", kind: "arrow", from: "cache", to: "cache" },
    ],
  };
  const decoded = decode({
    mode: "compose",
    statement: "Draw the request path.",
    targets: ["caching"],
    modelSolution: "Client, cache, server.",
    hints: ["Where does a read stop first?"],
    canvas,
  });
  expect(decoded.canvas).toEqual(canvas);
});
