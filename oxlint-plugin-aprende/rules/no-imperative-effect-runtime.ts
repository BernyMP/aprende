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

const memberCall = (
  callee: unknown,
): Option.Option<{ readonly object: string; readonly property: string }> => {
  const expression = unwrapExpression(callee);
  if (Option.isNone(expression) || expression.value.type !== "MemberExpression") {
    return Option.none();
  }
  const object = unwrapExpression(expression.value.object);
  const property = getPropertyName(expression.value.property);
  if (Option.isNone(property) || Option.isNone(object) || !isIdentifier(object)) {
    return Option.none();
  }
  return Option.some({ object: (object.value as { name: string }).name, property: property.value });
};

const importedName = (specifier: {
  imported: { type: string; name?: string; value?: unknown };
}): unknown =>
  specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value;

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep ManagedRuntime.make and Effect.runPromise* at application boundaries, out of services and shared modules.",
    },
  },
  create(context) {
    // Local names for the Effect and ManagedRuntime modules, whatever the file calls them.
    const effectNamespaces = new Set(["Effect"]);
    const runtimeNamespaces = new Set(["ManagedRuntime"]);
    const runtimeMakers = new Set<string>();
    return {
      ImportDeclaration(node) {
        const source = node.source.value;
        if (
          (source !== "effect/Effect" && source !== "effect/ManagedRuntime") ||
          node.importKind === "type"
        ) {
          return;
        }
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") {
            (source === "effect/Effect" ? effectNamespaces : runtimeNamespaces).add(
              specifier.local.name,
            );
            continue;
          }
          if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;
          const imported = importedName(specifier);
          if (source === "effect/Effect" && IMPERATIVE_EFFECT_METHODS.has(imported as string)) {
            context.report({ node: specifier, message: message(`Effect.${imported as string}`) });
          } else if (source === "effect/ManagedRuntime" && imported === "make") {
            runtimeMakers.add(specifier.local.name);
          }
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (
          Option.isSome(callee) &&
          isIdentifier(callee) &&
          runtimeMakers.has((callee.value as { name: string }).name)
        ) {
          context.report({ node: node.callee, message: message("ManagedRuntime.make") });
          return;
        }
        const call = memberCall(node.callee);
        if (Option.isNone(call)) return;
        const { object, property } = call.value;
        if (effectNamespaces.has(object) && IMPERATIVE_EFFECT_METHODS.has(property)) {
          context.report({ node: node.callee, message: message(`Effect.${property}`) });
        } else if (runtimeNamespaces.has(object) && property === "make") {
          context.report({ node: node.callee, message: message("ManagedRuntime.make") });
        }
      },
    };
  },
});
