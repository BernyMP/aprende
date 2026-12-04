import { defineRule } from "@oxlint/plugins";
import * as Option from "effect/Option";

import { getPropertyName, isIdentifier, unwrapExpression } from "../utils.ts";

const IMPERATIVE_EFFECT_METHODS = new Set([
  "runPromise",
  "runPromiseExit",
  "runPromiseWith",
  "runPromiseExitWith",
]);

const message = (runner: string) =>
  `${runner} belongs at an application boundary (React, a native callback, the CLI, an HTTP adapter), not in a service, repository or service constructor. Return the Effect and let the caller run it. A module that is a boundary adapter goes in this rule's excludeFiles in vite.config.ts; one bridge call inside a service module (an SDK callback) gets \`// oxlint-disable-next-line aprende/no-imperative-effect-runtime -- <why>\`.`;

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
        "Keep ManagedRuntime.make and Effect.runPromise* at application boundaries, out of services and shared modules.",
    },
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value !== "effect/Effect" || node.importKind === "type") return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;
          const imported =
            specifier.imported.type === "Identifier"
              ? specifier.imported.name
              : specifier.imported.value;
          if (IMPERATIVE_EFFECT_METHODS.has(imported)) {
            context.report({ node: specifier, message: message(`Effect.${imported}`) });
          }
        }
      },
      CallExpression(node) {
        const runner = imperativeRunnerName(node.callee);
        if (Option.isNone(runner)) return;
        context.report({ node: node.callee, message: message(runner.value) });
      },
    };
  },
});
