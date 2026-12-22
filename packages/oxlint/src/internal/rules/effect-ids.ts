/**
 * The `effect-ids` rule: type IDs and context keys are named for the module
 * they belong to, as Effect's are: `"~effect/cli/CliError"`, `"effect/Clock"`.
 *
 * A type ID, a const named `TypeId` or `<Name>TypeId`, is
 * `"~<package>/<Module>[/<Name>]"`. A key of `Context.Service` or
 * `Context.Reference` is `"<package>/<Module>[/<Name>]"`. `<Module>` is the
 * module's path under `src/`:
 *
 * - in a Library's public module, its own;
 * - in a Library's internal module, the public module it serves, as
 *   Effect's `internal/` declares `"effect/Clock"`, never the internal path;
 * - in a package that exports no modules, such as a CLI, the module's own
 *   namespace, without its source folder: `Members` for `repo/Members.ts`.
 */
import { defineRule, type ESTree } from "vite-plus/lint/plugins";
import * as Modules from "../modules.ts";

const REFERENCE = "node_modules/effect/src";

/** The module paths an ID in `module` may start from. */
const allowedModules = (module: Modules.Module): ReadonlyArray<string> => {
  if (module.kind !== "library") return [module.namespace];
  if (module.isPublic) return [module.path];
  return module.publicModules.size > 0 ? [...module.publicModules].toSorted() : [module.namespace];
};

/** Whether `id` is `<prefix><Module>` or `<prefix><Module>/<Name>` for an allowed module. */
const matches = (id: string, prefix: string, modules: ReadonlyArray<string>) =>
  modules.some((name) => {
    const start = `${prefix}${name}`;
    return (
      id === start || (/^\/[A-Za-z0-9]+$/.test(id.slice(start.length)) && id.startsWith(start))
    );
  });

const expectedOf = (prefix: string, modules: ReadonlyArray<string>) =>
  modules.length === 1 ? `${prefix}${modules[0]}` : `${prefix}<${modules.join("|")}>`;

/** Whether `node` is `Context.Service` or `Context.Reference`. */
const isContextConstructor = (node: ESTree.Node) =>
  node.type === "MemberExpression" &&
  node.object.type === "Identifier" &&
  node.object.name === "Context" &&
  node.property.type === "Identifier" &&
  (node.property.name === "Service" || node.property.name === "Reference");

/** The string literal a context key is given in `call`, in either of its forms. */
const keyOf = (call: ESTree.CallExpression) => {
  // `Context.Service<A, S>()("key")`, the class form, or `Context.Service<S>("key")`.
  const named =
    (call.callee.type === "CallExpression" && isContextConstructor(call.callee.callee)) ||
    (isContextConstructor(call.callee) && call.arguments.length > 0);
  const [key] = call.arguments;
  return named && key?.type === "Literal" && typeof key.value === "string" ? key : undefined;
};

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Type IDs and context keys are named for the module they belong to." },
    messages: {
      typeId: `Type ID {{id}} is named for its module, as {{expected}}[/<Name>], as Effect's are in ${REFERENCE}.`,
      key: `Context key {{id}} is named for the module it serves, as {{expected}}[/<Name>], as Effect's are in ${REFERENCE}.`,
    },
  },
  createOnce(context) {
    let module: Modules.Module | undefined;
    const check = (node: ESTree.Node, id: string, messageId: "typeId" | "key") => {
      if (module === undefined) return;
      const prefix = `${messageId === "typeId" ? "~" : ""}${module.packageName}/`;
      const modules = allowedModules(module);
      if (matches(id, prefix, modules)) return;
      context.report({ node, messageId, data: { id, expected: expectedOf(prefix, modules) } });
    };
    return {
      Program() {
        module = Modules.moduleAt(context.filename);
      },
      VariableDeclarator(node) {
        const { id, init } = node;
        if (
          id.type === "Identifier" &&
          /(?:^|[a-z])TypeId$/.test(id.name) &&
          init?.type === "Literal" &&
          typeof init.value === "string"
        ) {
          check(init, init.value, "typeId");
        }
      },
      CallExpression(node) {
        const key = keyOf(node);
        if (key !== undefined && typeof key.value === "string") check(key, key.value, "key");
      },
    };
  },
});
