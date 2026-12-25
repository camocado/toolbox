/**
 * The `ts` examples in a source file's doc comments, and the compiler's
 * report on them, mapped back to the lines they came from.
 */
import type * as CompilerRun from "../CompilerRun.ts";

/**
 * One example: the code of a ` ```ts ` block in a doc comment, with the
 * comment's leading `*` taken off each line.
 *
 * @internal
 */
export interface Example {
  /** The source line, from 1, that the example's first line of code is on. */
  readonly line: number;
  /** The code, one line per source line, ending in a newline. */
  readonly code: string;
  /** How many characters were taken off the front of each line, so columns map back. */
  readonly indents: ReadonlyArray<number>;
}

/** The fence that opens an example: `ts`, unless it says `skip-check`. */
const isExampleFence = (line: string) => /^```ts\s*$/.test(line);
/** Any opening fence, an example's or not, such as ` ```json ` or ` ```ts skip-check `. */
const isOpeningFence = (line: string) => /^```\S/.test(line);
const isClosingFence = (line: string) => /^```\s*$/.test(line);

/**
 * Every example in the doc comments (`/** … *\/`) of `text`, in order. A
 * block fenced ` ```ts skip-check `, or in any other language, is left out,
 * and so is a fence outside a doc comment.
 *
 * @internal
 */
export const examplesIn = (text: string): ReadonlyArray<Example> => {
  const examples: Array<Example> = [];
  /** The block being read, if any; `undefined` lines for one that isn't an example. */
  let block: { readonly start: number; readonly lines: Array<string> | undefined } | undefined;
  let indents: Array<number> = [];
  let inDoc = false;
  text.split("\n").forEach((raw, index) => {
    const opens = !inDoc && /^\s*\/\*\*(?!\/)/.test(raw);
    inDoc ||= opens;
    if (inDoc && !opens) {
      const prefix = /^\s*\*(?!\/) ?/.exec(raw)?.[0] ?? "";
      const line = raw.slice(prefix.length);
      if (block === undefined) {
        if (isOpeningFence(line)) {
          block = { start: index + 2, lines: isExampleFence(line) ? [] : undefined };
          indents = [];
        }
      } else if (isClosingFence(line)) {
        if (block.lines !== undefined) {
          examples.push({
            line: block.start,
            code: block.lines.map((l) => `${l}\n`).join(""),
            indents,
          });
        }
        block = undefined;
      } else if (block.lines !== undefined) {
        block.lines.push(line);
        indents.push(prefix.length);
      }
    }
    if (inDoc && raw.includes("*/")) {
      inDoc = false;
      block = undefined;
    }
  });
  return examples;
};

/**
 * An example as it was written for the compiler, and the source it came from.
 *
 * @internal
 */
export interface Written {
  /** Absolute path of the source file. */
  readonly source: string;
  readonly example: Example;
}

/**
 * `errors` with each one in a written example moved to the line and column it
 * came from. One on `project`, or naming no file, is put on `config`, at its
 * start, since its line is one of `project`'s; any other stays where it is.
 *
 * @internal
 */
export const atSource = (options: {
  readonly errors: ReadonlyArray<CompilerRun.CompilerError>;
  /** Each example by the absolute path it was written to. */
  readonly written: ReadonlyMap<string, Written>;
  /** Absolute path of the config the examples were checked with. */
  readonly project: string;
  /** Absolute path of the package's own `tsconfig.json`. */
  readonly config: string;
}): ReadonlyArray<CompilerRun.CompilerError> =>
  options.errors.map((error) => {
    if (error.path === options.project) {
      return { ...error, path: options.config, line: 1, column: 1 };
    }
    const from = options.written.get(error.path);
    if (from === undefined) return error;
    return {
      ...error,
      path: from.source,
      line: from.example.line + error.line - 1,
      column: error.column + (from.example.indents[error.line - 1] ?? 0),
    };
  });
