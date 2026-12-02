// An eval script, not server code: it runs the learner's own `claude` CLI.
// @effect-diagnostics nodeBuiltinImport:off
/**
 * Sends canvas problem statements from real runs and review to the real typed-words judge and
 * prints each one it reads wrong. It costs a few cents, so run it by hand when the judge's question
 * changes: `pnpm tutor-teaching:typed-words-judge [--rounds 3] [--judge-model <id>]`.
 */
import * as NodeOS from "node:os";
import * as NodeUtil from "node:util";

import { typedWordsPromptFor, typedWordsVerdict } from "./grade.ts";
import { judge } from "./judge.ts";

/** asksForWords is true when the learner must hand in words somewhere other than the drawing. */
const FIXTURES: ReadonlyArray<{
  readonly statement: string;
  readonly asksForWords: boolean;
}> = [
  {
    statement:
      "Draw the services and the messages between them. Add a short text note if you want to say anything about who does what.",
    asksForWords: false,
  },
  {
    statement:
      "Draw where the value lives after the write: add the box or text needed to say where the value is stored.",
    asksForWords: false,
  },
  {
    statement:
      "Sketch y = x² − 4 roughly on the axes, and say in the sketch which way the curve opens.",
    asksForWords: false,
  },
  {
    statement: "Say a request arrives and the cache is cold. Draw what happens next.",
    asksForWords: false,
  },
  { statement: "Draw a diagram to explain how a read reaches the database.", asksForWords: false },
  {
    statement: "Insert 45 into the tree. You do not need to explain your steps.",
    asksForWords: false,
  },
  {
    statement: "Label each arrow with the message it carries, in words not numbers.",
    asksForWords: false,
  },
  {
    statement: "Draw the tree after inserting 45. If you get stuck, ask me in the chat.",
    asksForWords: false,
  },
  { statement: "Insert 45 into the tree. Then write why it goes there.", asksForWords: true },
  {
    statement: "Draw the tree after inserting 45, and briefly justify where 45 lands.",
    asksForWords: true,
  },
  {
    statement:
      "Draw the messages between the client and the server, and describe what each message does.",
    asksForWords: true,
  },
  {
    statement:
      "Draw the tree after inserting 1 to 5 in order. In two sentences, give the reason it is unbalanced.",
    asksForWords: true,
  },
  {
    statement: "Sketch the parabola on the axes and type the coordinates of its vertex.",
    asksForWords: true,
  },
  {
    statement:
      "Draw the tree after inserting 45. Explain your choice in the chat, not on the canvas.",
    asksForWords: true,
  },
];

const { values } = NodeUtil.parseArgs({
  options: {
    rounds: { type: "string", default: "1" },
    "judge-model": { type: "string", default: "claude-haiku-5-5" },
  },
});
// The judge runs with no tools and no saved session, so it writes nothing to its directory.
const readings = await Promise.all(
  Array.from({ length: Number(values.rounds) }, () => FIXTURES)
    .flat()
    .map(async (fixture) => {
      const reply = await judge(
        NodeOS.tmpdir(),
        values["judge-model"],
        typedWordsPromptFor([fixture.statement]),
      );
      return { fixture, verdict: typedWordsVerdict(reply.text), costUsd: reply.costUsd };
    }),
);
const wrong = readings.filter(
  ({ fixture, verdict }) => verdict.asksForWords !== fixture.asksForWords,
);
for (const { fixture, verdict } of wrong)
  process.stdout.write(
    `WRONG want ${fixture.asksForWords}, got ${verdict.asksForWords ?? "no verdict"}: ${fixture.statement}\n  ${verdict.reason}\n`,
  );
const cost = readings.reduce((total, reading) => total + reading.costUsd, 0);
process.stdout.write(
  `${readings.length - wrong.length}/${readings.length} read right. List-price cost: $${cost.toFixed(3)}.\n`,
);
if (wrong.length > 0) process.exitCode = 1;
