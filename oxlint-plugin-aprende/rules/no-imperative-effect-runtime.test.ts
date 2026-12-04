import { assert, describe } from "@effect/vitest";

import { createOxlintRuleHarness } from "../test/utils.ts";

const rule = createOxlintRuleHarness("aprende/no-imperative-effect-runtime", {
  filename: "service.ts",
});

describe("aprende/no-imperative-effect-runtime", () => {
  rule.valid(
    "allows returning an Effect and other runners",
    `
      import * as Effect from "effect/Effect";

      import type { runPromise } from "effect/Effect";

      export const load = () => Effect.succeed("ok");
      export const fork = Effect.runFork;
      export type Run = typeof runPromise;
    `,
  );

  for (const method of [
    "runPromise",
    "runPromiseExit",
    "runPromiseWith",
    "runPromiseExitWith",
  ] as const) {
    rule.invalid(
      `reports Effect.${method}`,
      `
        import * as Effect from "effect/Effect";

        export const load = () => Effect.${method}(Effect.succeed("ok"));
      `,
      (output) => {
        assert.match(output, new RegExp(`Effect\\.${method} belongs at an application boundary`));
      },
    );
  }

  rule.invalid(
    "reports a named runner import from effect/Effect",
    `
      import { runPromise } from "effect/Effect";
      import * as Effect from "effect/Effect";

      export const load = () => runPromise(Effect.void);
    `,
    (output) => {
      assert.match(output, /Effect\.runPromise belongs at an application boundary/);
    },
  );

  rule.invalid(
    "reports runners through a renamed Effect namespace",
    `
      import * as E from "effect/Effect";

      export const load = () => E.runPromise(E.void);
    `,
    (output) => {
      assert.match(output, /Effect\.runPromise belongs at an application boundary/);
    },
  );

  rule.invalid(
    "reports a named ManagedRuntime make import",
    `
      import * as Layer from "effect/Layer";
      import { make as makeRuntime } from "effect/ManagedRuntime";

      export const runtime = makeRuntime(Layer.empty);
    `,
    (output) => {
      assert.match(output, /ManagedRuntime\.make belongs at an application boundary/);
    },
  );

  rule.invalid(
    "reports a runner passed as a value",
    `
      import * as Effect from "effect/Effect";

      export const load = () => Effect.void.pipe(Effect.runPromise);
    `,
    (output) => {
      assert.match(output, /Effect\.runPromise belongs at an application boundary/);
    },
  );

  rule.invalid(
    "reports make through a renamed ManagedRuntime namespace",
    `
      import * as Layer from "effect/Layer";
      import * as MR from "effect/ManagedRuntime";

      export const runtime = MR.make(Layer.empty);
    `,
    (output) => {
      assert.match(output, /ManagedRuntime\.make belongs at an application boundary/);
    },
  );

  rule.invalid(
    "reports ManagedRuntime.make",
    `
      import * as Layer from "effect/Layer";
      import * as ManagedRuntime from "effect/ManagedRuntime";

      export const runtime = ManagedRuntime.make(Layer.empty);
    `,
    (output) => {
      assert.match(output, /ManagedRuntime\.make belongs at an application boundary/);
    },
  );
});
