import { defineRule } from "@oxlint/plugins";
import * as Option from "effect/Option";

import { getPropertyName, isIdentifier, unwrapExpression } from "../utils.ts";

const IMPERATIVE_EFFECT_METHODS = new Set(["runPromise", "runPromiseExit"]);

const imperativeRunnerName = (callee: unknown): Option.Option<string> => {
  const expression = unwrapExpression(callee);
  if (Option.isNone(expression) || expression.value.type !== "MemberExpression") {
    return Option.none();
  }

  const object = unwrapExpression(expression.value.object);
  const property = getPropertyName(expression.value.property);
  if (Option.isNone(property)) return Option.none();

  if (isIdentifier(object, "Effect") && IMPERATIVE_EFFECT_METHODS.has(property.value)) {
    return Option.some(`Effect.${property.value}`);
  }
  if (isIdentifier(object, "ManagedRuntime") && property.value === "make") {
    return Option.some("ManagedRuntime.make");
  }
  return Option.none();
};

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep ManagedRuntime.make, Effect.runPromise and Effect.runPromiseExit at application boundaries, out of services and shared modules.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const runner = imperativeRunnerName(node.callee);
        if (Option.isNone(runner)) return;
        context.report({
          node: node.callee,
          message: `${runner.value} belongs at an application boundary (React, a native callback, the CLI, an HTTP adapter), not in a service, repository or service constructor. Return the Effect and let the caller run it. A named adapter that bridges a service into a Promise API goes in this rule's excludeFiles in vite.config.ts.`,
        });
      },
    };
  },
});
