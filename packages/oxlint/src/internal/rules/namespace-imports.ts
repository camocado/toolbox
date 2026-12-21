/**
 * The `namespace-imports` rule: a file that takes more than one export from a
 * module of its own package imports that module as a namespace, and then takes
 * none of them by name.
 *
 * The call site then says which module a name is from, as `Plan.create` does.
 * A module a file takes one export from may be imported by name.
 *
 * For example, the rule reports `import { create, check } from "./plan.ts"`,
 * and allows `import * as Plan from "./plan.ts"` and
 * `import { create } from "./plan.ts"`. It leaves an import of another package,
 * or of an `index` module, alone: an entry point may export namespaces, as
 * `@camocado/clikit` does.
 */
import * as path from "node:path";
import { defineRule, type ESTree } from "vite-plus/lint/plugins";
import * as Specifiers from "../specifiers.ts";

/** The extension of a module, which an import may leave out or name as built. */
const MODULE_EXTENSION = /\.[cm]?[jt]sx?$/;

/**
 * The module of the file's own package that `specifier` names, the same however
 * it is spelled: by a relative path, or a subpath import such as `#src/plan`.
 * `undefined` for another package's, or an entry point.
 */
const ownModule = (options: { readonly filename: string; readonly specifier: string }) => {
  const { filename, specifier } = options;
  const isRelative = Specifiers.isRelative(specifier);
  if (!isRelative && !specifier.startsWith("#")) return undefined;
  const module = specifier.replace(MODULE_EXTENSION, "");
  // `.` and `..`, alone or at the end of a path, name a folder, and so its index.
  if (/(?:^|\/)(?:index|\.{1,2}|)$/.test(module)) return undefined;
  return isRelative ? path.resolve(path.dirname(filename), module) : module;
};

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

/** What a file has imported from one module so far. */
interface Imported {
  /** The exports it takes by name. */
  readonly names: Set<string>;
  /** What it calls the module's namespace, once it imports that. */
  namespace: string | undefined;
}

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
      besideNamespace:
        "{{names}} is from '{{specifier}}', which this file also imports as {{namespace}}: use it from the namespace.",
    },
  },
  createOnce(context) {
    const modules = new Map<string, Imported>();
    return {
      Program: () => modules.clear(),
      ImportDeclaration: (node: ESTree.ImportDeclaration) => {
        const specifier = node.source.value;
        const module = ownModule({ filename: context.filename, specifier });
        if (module === undefined) return;
        const imported = modules.get(module) ?? { names: new Set(), namespace: undefined };
        modules.set(module, imported);
        const before = { names: imported.names.size, namespace: imported.namespace };
        for (const one of node.specifiers) {
          const name = exportTaken(one);
          if (name === undefined) {
            imported.namespace ??= one.local.name;
          } else {
            imported.names.add(name);
          }
        }
        const { names, namespace } = imported;
        // Only the import that adds to them, so a second one of the same name isn't reported.
        if (names.size === before.names && namespace === before.namespace) return;
        const data = { names: [...names].join(", "), specifier };
        if (names.size > 1) {
          context.report({ node, messageId: "severalByName", data });
        } else if (names.size === 1 && namespace !== undefined) {
          context.report({ node, messageId: "besideNamespace", data: { ...data, namespace } });
        }
      },
    };
  },
});
