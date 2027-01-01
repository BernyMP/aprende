import {
  LEARNING_TOOL_NAMES,
  EnvironmentId,
  ProviderInstanceId,
  ThreadId,
} from "@aprende/contracts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { McpSchema, McpServer } from "effect/ai";

import * as LearningService from "../../../learning/LearningService.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccessTestkit from "../../McpToolAccess.testkit.ts";
import * as LearnHandlers from "./handlers.ts";
import { LearnToolkit } from "./tools.ts";

const threadId = ThreadId.make("thread-learn-handlers");
const invocation: McpInvocationContext.McpInvocationScope = {
  environmentId: EnvironmentId.make("environment-learn-handlers"),
  requestNamespace: "session-learn-handlers",
  thread: {
    threadId,
    providerSessionId: "session-learn-handlers",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  capabilities: new Set(["orchestration"] as const),
  issuedAt: 1,
};
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  clientCapabilities: {},
  clientInfo: { name: "learn-handlers-test", version: "1.0.0" },
  protocolVersion: "2025-06-18",
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "learn-handlers-test", version: "1.0.0" },
  },
  getClient: Effect.die("unused"),
});

const note = 'Text sizes itself to its words, so its size was dropped: w from "t".';

const layer = McpHttpServer.toolkitRegistration(LearnToolkit, LearnHandlers.layer).pipe(
  Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
  Layer.provide(
    Layer.mergeAll(
      McpToolAccessTestkit.liveThreadsLayer,
      Layer.mock(LearningService.LearningService)({
        allowTool: () => Effect.void,
        poseProblem: () =>
          Effect.succeed({ problemId: "prob-1", note, replaced: true, preloaded: false }),
      }),
      NodeServices.layer,
      NodeCrypto.layer,
    ),
  ),
);

it.effect("advertises only current learning tools and tap beats for new practice", () =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const tools = server.tools.map(({ tool }) => tool);
    expect(tools.map((tool) => tool.name).toSorted()).toEqual([...LEARNING_TOOL_NAMES].toSorted());
    expect(tools.some((tool) => tool.name === "finish_measuring")).toBe(false);
    const beats = JSON.stringify(tools.find((tool) => tool.name === "run_sequence")?.inputSchema);
    expect(beats).toContain("cloze");
    expect(beats).not.toMatch(/faded_blank|predict/);
    const question = JSON.stringify(
      tools.find((tool) => tool.name === "ask_question")?.inputSchema,
    );
    expect(question).toContain("check");
    expect(question).not.toMatch(/measure|predict/);
  }).pipe(Effect.provide(layer)),
);

it.effect("tells the tutor in pose_problem's reply what the server dropped and replaced", () =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const result = yield* server
      .callTool({
        name: "pose_problem",
        arguments: {
          mode: "compose",
          statement: "Label the box.",
          targets: ["caching"],
          modelSolution: "A cache.",
          hints: ["Where does a read stop first?"],
          canvas: {
            background: "blank",
            elements: [{ id: "t", kind: "text", label: "Hi", x: 0, y: 0, w: 2 }],
          },
        },
      })
      .pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
        Effect.provideService(McpSchema.McpServerClient, client),
      );
    const text = result.content[0];
    expect(result.isError).not.toBe(true);
    const { message } = JSON.parse(text?.type === "text" ? text.text : "{}");
    expect(message).toBe(
      `${note} ${LearnHandlers.LEARN_TOOL_MESSAGES.pose_problem} ${LearnHandlers.LEARN_TOOL_MESSAGES.replaced}`,
    );
  }).pipe(Effect.provide(layer)),
);

it("gives the tutor a concrete next call on the saved node before it finishes its reply", () => {
  const first = LearnHandlers.setPlanMessage([{ id: "contrast" }], undefined);
  expect(first).toContain("linked run_sequence now");
  expect(first).toContain('planNodeId "contrast"');
  expect(first).toContain("3–5 tap-only beats");
  const apply = LearnHandlers.setPlanMessage([{ id: "decide" }], {
    id: "t0",
    title: "Compare offers",
  });
  expect(apply).toContain('planNodeId "decide"');
  expect(apply).toContain("Compare offers");
  expect(apply).not.toContain("ask_question");
});

it("asks for a fuller map when set_map leaves fewer than three topics", () => {
  const topics = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: `t-${index}`,
      title: `Topic ${index}`,
      status: "todo" as const,
    }));
  const message = (count: number) =>
    LearnHandlers.setMapMessage({
      first: true,
      lessonTopic: { id: "t-0", title: "Topic 0" },
      topics: topics(count),
    });
  expect(message(1)).toContain(LearnHandlers.LEARN_TOOL_MESSAGES.set_map_thin);
  expect(message(5)).not.toContain(LearnHandlers.LEARN_TOOL_MESSAGES.set_map_thin);
});
