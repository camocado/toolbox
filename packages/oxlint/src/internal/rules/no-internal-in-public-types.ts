/**
 * The `no-internal-in-public-types` rule: a public module's exported
 * declarations name no type from an internal module.
 *
 * An `internal/` module holds how its package works, and a public one what
 * the rest of the package, or another, may use. Whoever uses a public
 * declaration uses the types it names, so a type it names is not internal, and
 * belongs in a public module. That holds in a Library and in a CLI, whose own
 * modules are public modules though it exports none.
 *
 * In a Library it also breaks the published types. Every export of an internal
 * module carries `@internal`, which the build's `stripInternal` leaves out of
 * the shipped `.d.ts`, so a public declaration that names one ships a
 * reference to nothing: a consumer that checks its libraries gets an error,
 * and one with `skipLibCheck` gets `any`.
 *
 * The rule reads syntax only: what an exported declaration writes out in its
 * types, interfaces it extends and classes it extends or implements. A type
 * the compiler infers is the release check's to catch, and so is one written
 * inside a function's body, which never reaches the declarations.
 */
import * as path from "node:path";
import { defineRule, type ESTree } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";

/**
 * The `src/` that `filename` is in, when its package has public modules, as a
 * Library or a CLI does, and it isn't internal or a declaration file.
 */
const publicSrcOf = (filename: string): string | undefined => {
  const owner = Packages.ownerOf(path.dirname(filename));
  if (owner === undefined || filename.endsWith(".d.ts")) return undefined;
  const [root, ...folders] = Packages.segmentsIn(owner, filename).slice(0, -1);
  if (root !== "src" || folders.includes("internal")) return undefined;
  const { isLibrary, isCli } = Packages.listingOf(owner);
  return isLibrary || isCli ? path.join(owner, "src") : undefined;
};

/** The name a type, `typeof` or heritage reference starts from: `A` in `A.B.C`. */
const rootOf = (node: ESTree.Node): string | undefined => {
  switch (node.type) {
    case "Identifier":
      return node.name;
    case "TSQualifiedName":
      return rootOf(node.left);
    case "MemberExpression":
      return rootOf(node.object);
    default:
      return undefined;
  }
};

const FUNCTIONS: ReadonlySet<string> = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

/** Whether `node` is in an exported declaration, outside any function's body. */
const inPublicDeclaration = (node: ESTree.Node): boolean => {
  for (
    let child = node, parent = node.parent;
    parent !== null;
    child = parent, parent = parent.parent
  ) {
    if (FUNCTIONS.has(parent.type) && "body" in parent && parent.body === child) return false;
    if (parent.type === "ExportNamedDeclaration" || parent.type === "ExportDefaultDeclaration") {
      return true;
    }
  }
  return false;
};

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "A public module's exported declarations name no type from an internal module.",
    },
    messages: {
      internal:
        "{{name}} is in an `internal/` module, but an exported declaration of this public module uses it. Move {{name}} to a public module.",
    },
  },
  createOnce(context) {
    let src: string | undefined;
    const internal = new Set<string>();
    const check = (reference: ESTree.Node | null | undefined) => {
      if (src === undefined || reference === null || reference === undefined) return;
      const root = rootOf(reference);
      if (root === undefined || !internal.has(root) || !inPublicDeclaration(reference)) return;
      context.report({
        node: reference,
        messageId: "internal",
        data: { name: context.sourceCode.getText(reference) },
      });
    };
    return {
      Program() {
        src = publicSrcOf(context.filename);
        internal.clear();
      },
      ImportDeclaration(node) {
        const specifier = node.source.value;
        if (src === undefined || !specifier.startsWith(".")) return;
        const resolved = path.resolve(path.dirname(context.filename), specifier);
        if (!path.relative(src, resolved).split(path.sep).includes("internal")) return;
        for (const imported of node.specifiers) internal.add(imported.local.name);
      },
      TSTypeReference: (node) => check(node.typeName),
      TSTypeQuery: (node) => check(node.exprName),
      TSInterfaceHeritage: (node) => check(node.expression),
      TSClassImplements: (node) => check(node.expression),
      ClassDeclaration: (node) => check(node.superClass),
      ClassExpression: (node) => check(node.superClass),
    };
  },
});
