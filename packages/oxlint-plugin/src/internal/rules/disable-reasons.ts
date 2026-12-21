/**
 * The `disable-reasons` rule: every comment that turns a rule off says why,
 * after `--`.
 *
 * A rule turned off is an exception, and an exception without its reason
 * can't be checked when the code around it changes. The rule reports each
 * `oxlint-disable`, `oxlint-disable-line` and `oxlint-disable-next-line`
 * comment, and each `eslint-` one oxlint also obeys, with nothing after `--`.
 * Which rules it turns off doesn't matter: every rule at once needs a reason
 * too. A comment that turns a rule back on needs none.
 */
import { defineRule } from "vite-plus/lint/plugins";

/** A comment that turns rules off, by its text. */
const DISABLE = /^(?:oxlint|eslint)-disable(?:-line|-next-line)?(?:\s|$)/;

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
    docs: { description: "Every comment that turns a rule off says why, after --." },
    messages: {
      noReason:
        "Say why the rule doesn't hold here, after --: // oxlint-disable-next-line <rule> -- <reason>",
    },
  },
  createOnce(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const text = comment.value.trim();
          if (DISABLE.test(text) && REASON.exec(text)?.[1] === undefined) {
            context.report({ loc: comment.loc, messageId: "noReason" });
          }
        }
      },
    };
  },
});
