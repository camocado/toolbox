/**
 * The `namespace-imports` rule: a file that takes more than one export from a
 * module of its own package imports that module as a namespace.
 *
 * The call site then says which module a name is from, as `Plan.create` does.
 * A module a file takes one export from may be imported by name.
 *
 * For example, the rule reports `import { create, check } from "./plan.ts"`,
 * and allows `import * as Plan from "./plan.ts"` and
 * `import { create } from "./plan.ts"`. It leaves an import of another package
 * alone: its root may export namespaces, as `@camocado/clikit` does.
 */
import { defineRule, type ESTree } from "vite-plus/lint/plugins";

/** A module of the file's own package: a relative path, or a subpath import such as `#src/plan`. */
const isOwnModule = (specifier: string) => /^(?:\.\.?(?:\/|$)|#)/.test(specifier);

/** The export a specifier takes by name, or `undefined` for a namespace. */
const exportTaken = (specifier: ESTree.ImportDeclaration["specifiers"][number]) => {
  switch (specifier.type) {
    case "ImportDefaultSpecifier":
      return "default";
    case "ImportSpecifier":
      return specifier.imported.type === "Identifier"
        ? specifier.imported.name
        : specifier.imported.value;
    case "ImportNamespaceSpecifier":
      return undefined;
  }
};

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "A module a file takes more than one export from is imported as a namespace.",
    },
    messages: {
      severalByName:
        "{{names}} are all from '{{specifier}}': import a module you take more than one export from as a namespace, with import * as.",
    },
  },
  createOnce(context) {
    /** The exports this file has taken by name so far, by the module they are from. */
    const taken = new Map<string, Set<string>>();
    return {
      Program: () => taken.clear(),
      ImportDeclaration: (node: ESTree.ImportDeclaration) => {
        const specifier = node.source.value;
        if (!isOwnModule(specifier)) return;
        const names = taken.get(specifier) ?? new Set();
        const before = names.size;
        for (const one of node.specifiers) {
          const name = exportTaken(one);
          if (name !== undefined) names.add(name);
        }
        taken.set(specifier, names);
        // Only the import that adds to them, so a second one of the same name isn't reported.
        if (names.size > 1 && names.size > before) {
          context.report({
            node,
            messageId: "severalByName",
            data: { names: [...names].join(", "), specifier },
          });
        }
      },
    };
  },
});
