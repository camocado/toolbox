/**
 * Holding a file rk writes to the text rk gives it.
 */
import * as Effect from "effect/Effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";

/**
 * Writes `text` into `file` as a fix, whose Finding says whether it was
 * `missing` or `different`. A file that already holds it is left unwritten.
 *
 * @internal
 */
export const keepFile = Effect.fnUntraced(function* (options: {
  readonly file: string;
  readonly text: string;
  readonly missing: string;
  readonly different: string;
}) {
  const { file, text, missing, different } = options;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  if (!(yield* draft.exists(file))) {
    return yield* findings.fix(missing, draft.writeFileString(file, text));
  }
  if ((yield* draft.readFileString(file)) !== text) {
    yield* findings.fix(different, draft.writeFileString(file, text));
  }
});
