import { defineRule } from "@oxlint/plugins";

const IMPORT_MESSAGE =
  'Import the service module as a namespace and use its layer: `import * as Foo from "./Foo.ts"`, then `Foo.layer`.';
const EXPORT_MESSAGE =
  'Re-export the whole service module: `export * as Foo from "./Foo.ts"`, not its `make` or `layer` alone.';

const nameOf = (node: { type: string; name?: string; value?: unknown }) =>
  node.type === "Identifier" ? node.name : node.value;

export default defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Require namespace imports of service modules: no named `layer` imports and no `make`/`layer` re-exports.",
    },
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type") return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;
          if (nameOf(specifier.imported) === "layer") {
            context.report({ node: specifier, message: IMPORT_MESSAGE });
          }
        }
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === "type") return;
        // `export const tokenStoreLayer = TokenStore.layer` renames another module's layer.
        if (node.declaration?.type === "VariableDeclaration") {
          for (const declarator of node.declaration.declarations) {
            const init = declarator.init;
            if (
              init?.type === "MemberExpression" &&
              !init.computed &&
              init.object.type === "Identifier" &&
              init.property.type === "Identifier" &&
              (init.property.name === "layer" || init.property.name === "make")
            ) {
              context.report({ node: declarator, message: EXPORT_MESSAGE });
            }
          }
        }
        for (const specifier of node.specifiers) {
          if (specifier.exportKind === "type") continue;
          const local = nameOf(specifier.local);
          const exported = nameOf(specifier.exported);
          // `export { layer }` from the module that defines it is the module's own export.
          if (node.source === null && local === exported) continue;
          // Packages choose their own export shape; the rule is about this repo's service modules.
          if (node.source !== null && !/^\.\.?\//.test(String(node.source.value))) continue;
          if (local === "layer" || local === "make") {
            context.report({ node: specifier, message: EXPORT_MESSAGE });
          }
        }
      },
    };
  },
});
