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

/** First statements with no doc comment of their own, so one above them is the header's. */
const UNDOCUMENTED: ReadonlySet<string> = new Set([
  "ImportDeclaration",
  "TSImportEqualsDeclaration",
  "ExpressionStatement",
]);

/**
 * The module's header: the first doc comment before its first statement, or
 * in the file when it has none. The doc comment of that statement is no
 * header: the last one before an export, or before another declaration when no
 * blank line parts them. `touching` is that declaration's, when it is all
 * there is: likely a header that lacks its blank line.
 */
const headerOf = (options: {
  readonly program: ESTree.Program;
  readonly docOf: (node: ESTree.Node) => Comment | null;
  readonly text: string;
}): { readonly header: Comment | null; readonly touching: Comment | null } => {
  const { program, docOf, text } = options;
  const first = program.body[0];
  if (first === undefined) return { header: program.comments.find(isDoc) ?? null, touching: null };
  const last = UNDOCUMENTED.has(first.type) ? null : docOf(first);
  const exported = EXPORTS.has(first.type);
  const firstsDoc =
    last !== null && (exported || !/\n\s*\n/.test(text.slice(last.end, first.start))) ? last : null;
  const header =
    program.comments.find(
      (comment) => isDoc(comment) && comment.end <= first.start && comment !== firstsDoc,
    ) ?? null;
  return { header, touching: header === null && !exported ? firstsDoc : null };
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
      touching:
        "The module has no header, as this comment describes the declaration right below it: put a blank line after it if it is the header, or add a header with @since above it.",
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
    /**
     * The last doc comment before `node`, whatever other comments are below
     * it, as TypeScript finds it. Oxlint has no `getJSDocComment`.
     */
    const docOf = (node: ESTree.Node) =>
      context.sourceCode.getCommentsBefore(node).findLast(isDoc) ?? null;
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
    /** Whether the default export has overload signatures too. */
    let defaultOverloaded = false;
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
        defaultOverloaded = false;
        if (!checked) return;
        const { header, touching } = headerOf({ program, docOf, text: context.sourceCode.text });
        if (touching !== null) {
          return context.report({ loc: touching.loc, messageId: "touching" });
        }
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
        if (node.declaration.type === "TSDeclareFunction") defaultOverloaded = true;
        else if (defaultOverloaded && node.declaration.type === "FunctionDeclaration") return;
        check(node, "default");
      },
    };
  },
});
