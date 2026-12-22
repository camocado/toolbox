/**
 * The `since-tags` rule: every export of a public module, and the module's
 * header, carries `@since` and the major version it first shipped in.
 *
 * `@since` tells a consumer which version an export needs, and once the
 * export ships the tag never changes. Effect's packages hold every export to
 * it, and so do ours: see `COMMENTS.md` in the `typescript` skill. It reads
 * a Public Library's public modules, as `Modules.moduleAt` finds them, and
 * its entry points, whatever the Library is written in: only a published
 * package has versions to name, and only a Library's are imported. The rest
 * it leaves alone: a CLI's and an app's modules, files outside `src/` such
 * as examples, and internal modules, whose exports carry `@internal`.
 */
import * as path from "node:path";
import { defineRule, type Comment, type ESTree, type Location } from "vite-plus/lint/plugins";
import * as Modules from "../modules.ts";
import * as Packages from "../packages.ts";

const isDoc = (comment: Comment) => comment.type === "Block" && comment.value.startsWith("*");

/** A tag, as a line of a doc comment starts with it. */
const tag = (name: string) => new RegExp(`^[\\s*]*@${name}\\b(.*)$`, "m");
const SINCE = tag("since");
const INTERNAL = tag("internal");
const VERSION = /^\s+(\d+)\.(\d+)\.(\d+)/;

/** What a doc comment says of `@since`. */
type Since =
  | { readonly kind: "major" }
  | { readonly kind: "notMajor"; readonly version: string }
  | { readonly kind: "noVersion" }
  | { readonly kind: "missing" };

/**
 * What `comment` says of `@since`: a major version such as `1.0.0`, the one
 * an export came in; another version, such as `1.2.0`; the tag with none, or
 * a word for one; or no tag.
 */
const sinceIn = (comment: Comment | null): Since => {
  const since = comment === null ? null : SINCE.exec(comment.value);
  if (since === null) return { kind: "missing" };
  const version = VERSION.exec(since[1] ?? "");
  if (version === null) return { kind: "noVersion" };
  const [whole = "", , minor, patch] = version;
  return minor === "0" && patch === "0"
    ? { kind: "major" }
    : { kind: "notMajor", version: whole.trim() };
};

/** Where a module with no header is reported. */
const FIRST_LINE: Location = {
  start: { line: 1, column: 0 },
  end: { line: 1, column: 0 },
};

const EXPORTS: ReadonlySet<string> = new Set([
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ExportDefaultDeclaration",
]);

/**
 * The module's header: the first doc comment before its first statement, or
 * in the file when it has none. The doc comment right before a first
 * statement that exports is that export's, so it is no header.
 */
const headerOf = (
  program: ESTree.Program,
  docOf: (node: ESTree.Node) => Comment | null,
): Comment | null => {
  const first = program.body[0];
  if (first === undefined) return program.comments.find(isDoc) ?? null;
  const firstExportsDoc = EXPORTS.has(first.type) ? docOf(first) : null;
  return (
    program.comments.find(
      (comment) => isDoc(comment) && comment.end <= first.start && comment !== firstExportsDoc,
    ) ?? null
  );
};

/**
 * What an `export { … }` or an exported declaration names, as a message
 * says it: `a, b` for a list or `const a = 1, b = 2`.
 */
const namesOf = (node: ESTree.ExportNamedDeclaration, text: (node: ESTree.Node) => string) => {
  const declaration = node.declaration;
  if (declaration === null) {
    return node.specifiers.map((specifier) => text(specifier.exported)).join(", ");
  }
  if (declaration.type === "VariableDeclaration") {
    return declaration.declarations.map((declarator) => text(declarator.id)).join(", ");
  }
  // Only `export default` leaves a function or class unnamed, but their type allows it here too.
  return declaration.id === null ? "The export" : text(declaration.id);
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
      description: "Every export of a public module, and the module's header, carries @since.",
    },
    messages: {
      missing:
        "{{name}} has no @since: add @since <major>.0.0, the major version it first ships in.",
      noVersion:
        "{{name}} has @since with no version: write <major>.0.0, the major version it first ships in.",
      notMajor:
        "{{name}} has @since {{version}}: name the major version it first ships in, as <major>.0.0.",
    },
  },
  createOnce(context) {
    /** Whether this file is one the rule reads: see the module's header. */
    let checked = false;
    /** The doc comment right before `node`, oxlint having no `getJSDocComment`. */
    const docOf = (node: ESTree.Node) => {
      const last = context.sourceCode.getCommentsBefore(node).at(-1);
      return last !== undefined && isDoc(last) ? last : null;
    };
    const report = (doc: Comment | null, loc: Location, name: string) => {
      const since = sinceIn(doc);
      switch (since.kind) {
        case "major":
          return;
        case "notMajor":
          return context.report({
            loc,
            messageId: "notMajor",
            data: { name, version: since.version },
          });
        case "noVersion":
        case "missing":
          return context.report({ loc, messageId: since.kind, data: { name } });
        default: {
          const _exhaustive: never = since;
          return _exhaustive;
        }
      }
    };
    /** Functions with overload signatures, whose implementation an editor never shows. */
    const overloaded = new Set<string>();
    const check = (node: ESTree.Node, name: string) => {
      const doc = docOf(node);
      if (doc !== null && INTERNAL.test(doc.value)) return;
      report(doc, node.loc, name);
    };
    return {
      Program(program) {
        const owner = Packages.ownerOf(path.dirname(context.filename));
        const listing = owner === undefined ? undefined : Packages.listingOf(owner);
        checked =
          listing?.published === true &&
          listing.kind === "library" &&
          (Modules.moduleAt(context.filename)?.isPublic === true ||
            Modules.isLibraryEntryPoint(context.filename));
        overloaded.clear();
        if (!checked) return;
        const header = headerOf(program, docOf);
        report(header, header?.loc ?? FIRST_LINE, "The module");
      },
      ExportNamedDeclaration(node) {
        if (!checked) return;
        const declaration = node.declaration;
        if (declaration?.type === "TSDeclareFunction" && declaration.id !== null) {
          overloaded.add(declaration.id.name);
        }
        if (
          declaration?.type === "FunctionDeclaration" &&
          declaration.id !== null &&
          overloaded.has(declaration.id.name)
        ) {
          return;
        }
        check(
          node,
          namesOf(node, (one) => context.sourceCode.getText(one)),
        );
      },
      ExportAllDeclaration(node) {
        if (!checked) return;
        const text = context.sourceCode.getText(node.exported ?? node);
        check(node, text.replace(/;$/, ""));
      },
      ExportDefaultDeclaration(node) {
        if (!checked) return;
        check(node, "default");
      },
    };
  },
});
