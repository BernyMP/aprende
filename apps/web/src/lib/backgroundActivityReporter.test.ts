import { EnvironmentRegistry } from "@aprende/client-runtime/connection";
import { EnvironmentId, WS_METHODS } from "@aprende/contracts";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as TestClock from "effect/testing/TestClock";
import { vi } from "vite-plus/test";

import * as BackgroundActivityReporter from "./backgroundActivityReporter.ts";

describe("observeBackgroundActivitySubscription", () => {
  it.effect("retains an observed subscription until its last finalizer runs", () =>
    Effect.gen(function* () {
      const environmentId = EnvironmentId.make("environment-observation-test");
      const scope = { type: "diagnostics" as const };
      const observe = () =>
        BackgroundActivityReporter.observeBackgroundActivitySubscription({
          environmentId,
          method: WS_METHODS.subscribeResourceTelemetry,
          input: {},
        });
      const releaseFirst = yield* observe();
      const releaseSecond = yield* observe();

      expect(BackgroundActivityReporter.retainedBackgroundScopes(environmentId)).toEqual([scope]);

      yield* releaseFirst;
      expect(BackgroundActivityReporter.retainedBackgroundScopes(environmentId)).toEqual([scope]);

      yield* releaseSecond;
      expect(BackgroundActivityReporter.retainedBackgroundScopes(environmentId)).toEqual([]);
    }),
  );
});

describe("layer", () => {
  beforeEach(() => {
    const target = new EventTarget();
    const listeners = {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    };
    vi.stubGlobal("window", {
      ...listeners,
      localStorage: { getItem: () => "client", setItem: () => undefined },
    });
    vi.stubGlobal("document", { ...listeners, visibilityState: "visible", hasFocus: () => true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // As when an environment's connection is torn down while its report is in flight.
  it.effect("keeps reporting after a report is interrupted", () =>
    Effect.gen(function* () {
      const entries = yield* SubscriptionRef.make(
        new Map([[EnvironmentId.make("environment-reporter-test"), {}]]),
      );
      let calls = 0;
      const registry = EnvironmentRegistry.EnvironmentRegistry.of({
        entries,
        run: () => {
          calls += 1;
          return calls === 1 ? Effect.failCause(Cause.interrupt()) : Effect.void;
        },
      } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);

      yield* Layer.build(
        BackgroundActivityReporter.layer.pipe(
          Layer.provide(Layer.succeed(EnvironmentRegistry.EnvironmentRegistry, registry)),
        ),
      );
      yield* TestClock.adjust("1 second");
      expect(calls).toBe(1);

      yield* TestClock.adjust("25 seconds");
      expect(calls).toBe(2);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps reporting after a report never settles", () =>
    Effect.gen(function* () {
      const entries = yield* SubscriptionRef.make(
        new Map([[EnvironmentId.make("environment-reporter-test"), {}]]),
      );
      let calls = 0;
      const registry = EnvironmentRegistry.EnvironmentRegistry.of({
        entries,
        run: () => {
          calls += 1;
          return calls === 1 ? Effect.never : Effect.void;
        },
      } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);

      yield* Layer.build(
        BackgroundActivityReporter.layer.pipe(
          Layer.provide(Layer.succeed(EnvironmentRegistry.EnvironmentRegistry, registry)),
        ),
      );
      yield* TestClock.adjust("1 second");
      expect(calls).toBe(1);

      yield* TestClock.adjust("25 seconds");
      expect(calls).toBe(2);
    }).pipe(Effect.scoped),
  );
});
