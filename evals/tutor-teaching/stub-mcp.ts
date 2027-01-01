#!/usr/bin/env node
// A stdio MCP server that plays aprende's tutor tools for one eval sample. run.ts writes the tool
// list and canned results to the file in STUB_CONFIG; each call is answered from it, or refused as
// the server would refuse it given the record in STUB_LOG, and appended there. The log's length numbers the
// cards across the sample's CLI runs.
// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeReadline from "node:readline";

import type { LearningOutlineTopic } from "@aprende/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { draftMapTopics } from "../../apps/server/src/learning/learningLogic.ts";
import { savedExamNote } from "../../apps/server/src/learning/notebookGoals.ts";
import {
  cardMessage,
  LEARN_TOOL_MESSAGES,
  poseProblemMessage,
  sequenceMessage,
  setMapMessage,
  setPlanMessage,
  setProfileMessage,
} from "../../apps/server/src/mcp/toolkits/learn/handlers.ts";
import {
  decodeToolInput,
  leavesCardOpen,
  parseStubLog,
  refusalFor,
  stubLesson,
  type StubCall,
  type StubOutline,
  type StubLogEntry,
} from "./stub-refusals.ts";

export interface StubConfig {
  readonly tools: ReadonlyArray<{
    readonly name: string;
    readonly description: string;
    readonly inputSchema: unknown;
    /** Codex refuses a tool not marked read-only under its never-ask, read-only policy. */
    readonly annotations?: {
      readonly readOnlyHint?: boolean;
      readonly destructiveHint?: boolean;
      readonly idempotentHint?: boolean;
      readonly openWorldHint?: boolean;
    };
  }>;
  /** Results keyed by tool name. A string is the `message` field; `{ id }` names the card. */
  readonly results: Readonly<Record<string, unknown>>;
  /** Programs the learner's computer lacks, each with the failure pose_problem gives for it. */
  readonly missingPrograms?: Readonly<Record<string, string>>;
  /** The learner's day, YYYY-MM-DD: the one the tutor's CLI states as today. */
  readonly today: string;
  /** The saved learner profile, which set_profile only fills. */
  readonly profile?: Readonly<Record<string, unknown>>;
}

const config = JSON.parse(NodeFS.readFileSync(process.env.STUB_CONFIG!, "utf8")) as StubConfig;
const logFile = process.env.STUB_LOG!;

const readLog = (): ReadonlyArray<StubLogEntry> =>
  NodeFS.existsSync(logFile) ? parseStubLog(NodeFS.readFileSync(logFile, "utf8")) : [];

const listed = (input: unknown, key: string): ReadonlyArray<Record<string, unknown>> => {
  const value = (input as Record<string, unknown>)[key];
  return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
};

/** The handlers pick a variant of these results from the input; the stub picks the same one. */
const variantOf = (name: string, input: unknown, log: ReadonlyArray<StubLogEntry>) => {
  // The server briefs a session once, on its first outline read.
  if (
    name === "get_outline" &&
    config.results.get_outline_first !== undefined &&
    !log.some((entry) => "name" in entry && entry.name === "get_outline")
  )
    return "get_outline_first";
  if (
    (name === "graph_search" || name === "review_due") &&
    (input as Record<string, unknown>).allNotebooks === true
  )
    return `${name}_all`;
  return name;
};

const resultFor = (
  name: string,
  input: unknown,
  log: ReadonlyArray<StubLogEntry>,
  note: string | undefined,
): unknown => {
  const number = log.length + 1;
  const replaced = leavesCardOpen(log);
  const staged = replaced && (input as Record<string, unknown>).preload === true;
  if (name === "graph_record")
    return {
      propositions: listed(input, "propositions").map(({ key, sameAs }, index) => ({
        key,
        id: sameAs ?? `p-${number}-${index + 1}`,
      })),
    };
  if (name === "ask_question")
    return {
      questionId: `q-${number}`,
      message: cardMessage(LEARN_TOOL_MESSAGES.ask_question, replaced, staged),
    };
  if (name === "pose_problem")
    return { problemId: `prob-${number}`, message: poseProblemMessage(note, replaced, staged) };
  if (name === "set_plan") {
    const lesson = stubLesson(
      [...log, { name, input: input as Record<string, unknown>, result: {} }],
      config.results.get_outline as StubOutline,
    );
    return {
      version: 1,
      message: setPlanMessage(
        listed(input, "nodes"),
        lesson.topics.find((topic) => topic.id === lesson.topicId),
      ),
    };
  }
  if (name === "set_profile") {
    // As the server saves it: a goal kind in a notebook goes on the notebook, and set fields stay.
    const outline = config.results.get_outline as { inNotebook?: boolean };
    const fields = input as Record<string, unknown>;
    const onNotebook = outline.inNotebook === true && typeof fields.goalKind === "string";
    const saved = config.profile ?? {};
    const kept = Object.entries(fields).flatMap(([key, value]) =>
      value === null || value === undefined || (key === "goalKind" && onNotebook)
        ? []
        : saved[key] !== undefined && saved[key] !== value
          ? [key]
          : [],
    );
    return { profile: saved, message: setProfileMessage({ kept, onNotebook }) };
  }
  if (name === "run_sequence")
    return {
      sequenceId: `seq-${number}`,
      message: sequenceMessage(
        (input as Record<string, unknown>).planNodeId !== undefined,
        replaced,
        staged,
      ),
    };
  if (name === "set_map") {
    // As the server answers: the session moves to the first topic the map leaves to do.
    const mapped = (config.results.get_outline as { topics?: ReadonlyArray<unknown> }).topics;
    const first =
      (mapped ?? []).length === 0 &&
      !log.some((entry) => "name" in entry && entry.name === "set_map" && !entry.refused);
    const kept = !Array.isArray((input as Record<string, unknown>).topics);
    let fresh = 0;
    const drafted = draftMapTopics(
      (config.results.get_outline as { topics?: ReadonlyArray<LearningOutlineTopic> }).topics ?? [],
      listed(input, "topics") as Array<{ title: string }>,
      () => `t-map-${++fresh}`,
    );
    const topics = "topics" in drafted ? drafted.topics : [];
    const at = topics.findIndex((topic) => topic.status === "todo");
    const date = (input as Record<string, unknown>).date;
    return {
      message: setMapMessage({
        first: first && !kept,
        ...(kept ? {} : { lessonTopic: topics[at] ?? null, topics }),
        ...(typeof date === "string" ? { dateNote: savedExamNote(date, config.today) } : {}),
      }),
    };
  }
  const canned = config.results[variantOf(name, input, log)];
  return typeof canned === "string" ? { message: canned } : (canned ?? { message: "Done." });
};

/** What setMap refuses, with the server's own messages. */
const mapRefusal = (input: Readonly<Record<string, unknown>>) => {
  const outline = config.results.get_outline as {
    inNotebook?: boolean;
    topics?: ReadonlyArray<{ id: string; title: string; status: "todo" | "learned" | "known" }>;
  };
  if (outline.inNotebook !== true) return "This session is not in a notebook, so it has no map.";
  if (typeof input.reason !== "string" || input.reason.trim().length === 0)
    return "Say in one sentence what the map changes.";
  if (!Array.isArray(input.topics)) return undefined;
  const drafted = draftMapTopics(
    outline.topics ?? [],
    listed(input, "topics") as Array<{ title: string }>,
    () => "t-new",
  );
  return "problem" in drafted ? drafted.problem : undefined;
};

const send = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);

NodeReadline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim().length === 0) return;
  const request = JSON.parse(line) as {
    id?: number | string;
    method: string;
    params?: { name?: string; arguments?: unknown; protocolVersion?: string };
  };
  if (request.id === undefined) return;
  switch (request.method) {
    case "initialize":
      return send({
        jsonrpc: "2.0",
        id: request.id,
        result: {
          protocolVersion: request.params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "aprende", version: "eval" },
        },
      });
    case "tools/list":
      return send({ jsonrpc: "2.0", id: request.id, result: { tools: config.tools } });
    case "tools/call": {
      const name = request.params?.name ?? "";
      const log = readLog();
      const decoded = decodeToolInput(name, request.params?.arguments, log);
      const input =
        "input" in decoded
          ? decoded.input
          : ((request.params?.arguments ?? {}) as Readonly<Record<string, unknown>>);
      const refusal =
        "refusal" in decoded
          ? decoded.refusal
          : name === "set_map"
            ? mapRefusal(decoded.input)
            : refusalFor(
                name,
                decoded.input,
                log,
                config.missingPrograms,
                config.results.get_outline as StubOutline,
              );
      const result =
        refusal === undefined
          ? resultFor(name, input, log, "note" in decoded ? decoded.note : undefined)
          : { _tag: "OrchestratorMcpFailure", code: "invalid_request", message: refusal };
      const call: StubCall = {
        name,
        input,
        result,
        ...(refusal === undefined
          ? { acceptedAt: Effect.runSync(Clock.currentTimeMillis) }
          : { refused: true }),
      };
      NodeFS.appendFileSync(logFile, `${JSON.stringify(call)}\n`);
      return send({
        jsonrpc: "2.0",
        id: request.id,
        result: {
          ...(refusal === undefined ? {} : { isError: true }),
          content: [{ type: "text", text: JSON.stringify(result) }],
        },
      });
    }
    default:
      return send({ jsonrpc: "2.0", id: request.id, result: {} });
  }
});
