import { assert, describe } from "@effect/vitest";

import { createOxlintRuleHarness } from "../test/utils.ts";

const rule = createOxlintRuleHarness("aprende/namespace-service-imports");

describe("aprende/namespace-service-imports", () => {
  rule.valid(
    "allows namespace imports, other named imports and a module's own exports",
    `
      import * as Foo from "./Foo.ts";
      import { FooWriteError } from "./Foo.ts";
      import type { layer as FooLayer } from "./Foo.ts";
      import { type layer as BarLayer } from "./Bar.ts";
      export * as Bar from "./Bar.ts";
      export { make as makeRuntime } from "effect/ManagedRuntime";
      const make = () => 1;
      const layer = make();
      export { layer, make };
      export const value = [Foo.layer, FooWriteError];
      export type Layer = typeof FooLayer | typeof BarLayer;
      export const fooLayer = Foo.layer.pipe((self) => self);
    `,
  );

  rule.invalid(
    "reports a renamed named layer import",
    `
      import { layer as fooLayer } from "./Foo.ts";
      export const value = fooLayer;
    `,
    (output) => {
      assert.match(output, /import \* as Foo from "\.\/Foo\.ts"`, then `Foo\.layer`/);
    },
  );

  rule.invalid(
    "reports a bare named layer import",
    `
      import { layer } from "@effect/platform-node/NodeServices";
      export const value = layer;
    `,
  );

  rule.invalid(
    "reports a renamed layer re-export",
    `
      export { layer as tokenStoreLayer } from "./tokenStore.ts";
    `,
    (output) => {
      assert.match(output, /export \* as Foo from "\.\/Foo\.ts"/);
    },
  );

  rule.invalid(
    "reports a layer renamed through a const export",
    `
      import * as TokenStore from "./tokenStore.ts";
      export const tokenStoreLayer = TokenStore.layer;
    `,
    (output) => {
      assert.match(output, /export \* as Foo from "\.\/Foo\.ts"/);
    },
  );

  rule.invalid(
    "reports a renamed make re-export of an import",
    `
      import * as TokenStore from "./tokenStore.ts";
      const { make } = TokenStore;
      export { make as makeTokenStore };
    `,
  );
});
