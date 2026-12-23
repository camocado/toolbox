/**
 * The `disable-reasons` rule: every comment that turns a rule off says why,
 * after `--`.
 *
 * A rule turned off is an exception, and an exception without its reason
 * can't be checked when the code around it changes. The rule reports each
 * `oxlint-disable`, `oxlint-disable-line` and `oxlint-disable-next-line`
 * comment, and each `eslint-` one oxlint also obeys, with nothing after `--`.
 * A comment that turns a rule back on needs none.
 *
 * It can't report a comment that turns off this rule too, by name or with every
 * other, for the file or for its own line: the comment silences the report.
 * repokit's `rk lint check` reports those, reason or not, from outside lint.
 *
 * `no-internal-imports` can't be turned off for a whole file, reason or not: it
 * asks why of each import, and a comment at the top would also excuse those
 * added later. That is reported here because the comment silences the rule
 * itself.
 */
import { defineRule } from "vite-plus/lint/plugins";

/** A comment that turns rules off, by its text. */
const DISABLE = /^(?:oxlint|eslint)-disable(?:-line|-next-line)?(?:\s|$)/;

/** A comment that turns `no-internal-imports` off for the rest of the file, alone or in a list. */
const INTERNAL_IMPORTS_IN_FILE =
  /^(?:oxlint|eslint)-disable\s(?:(?!\s--).)*camocado\/no-internal-imports(?![\w-])/s;

/** The reason, after the `--` that separates it from the rules, on as many lines as it takes. */
const REASON = /(?:^|\s)--\s*(\S.*)?$/s;

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Every comment that turns a rule off says why, after --, and none turns no-internal-imports off for a whole file.",
    },
    messages: {
      noReason:
        "Say why the rule doesn't hold here, after --: // oxlint-disable-next-line <rule> -- <reason>",
      eachImport:
        "This also excuses internal imports added to the file later: give each import its own comment, // oxlint-disable-next-line camocado/no-internal-imports -- <reason>",
    },
  },
  createOnce(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const text = comment.value.trim();
          if (INTERNAL_IMPORTS_IN_FILE.test(text)) {
            context.report({ loc: comment.loc, messageId: "eachImport" });
          } else if (DISABLE.test(text) && REASON.exec(text)?.[1] === undefined) {
            context.report({ loc: comment.loc, messageId: "noReason" });
          }
        }
      },
    };
  },
});
