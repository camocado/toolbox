import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, onTestFinished } from "@effect/vitest";

/** This package, as a Repo installs it: from its build in `dist/`. */
const packageDir = path.join(import.meta.dirname, "..", "..");

/** A problem `vp lint` reports, as a person reads it. */
export interface Problem {
  /** The file, by path from the Repo's root. */
  readonly file: string;
  /** The line it starts on. */
  readonly line: number;
  /** The rule, as oxlint names it, such as `eslint(no-restricted-imports)`; none for a directive. */
  readonly rule?: string;
  /** What is wrong. */
  readonly message: string;
  /** What to do instead, where the rule says: a `no-restricted-*` entry's own message. */
  readonly help?: string;
}

/** The part of `vp lint -f json`'s report this reads. */
interface Report {
  readonly diagnostics: ReadonlyArray<{
    readonly filename: string;
    readonly code?: string;
    readonly message: string;
    readonly help?: string;
    readonly labels: ReadonlyArray<{ readonly span: { readonly line: number } }>;
  }>;
}

/**
 * What `vp lint` reports, sorted by file and line, in a throwaway Repo on the
 * real disk with `config` as its `vite.config.ts` and holding `files`, by path.
 * It has this package installed as `@camocado/oxlint`, and goes when the test
 * ends.
 */
export const lint = (config: string, files: Readonly<Record<string, string>>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-repo-"));
  onTestFinished(() => fs.rmSync(dir, { recursive: true }));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  write("package.json", JSON.stringify({ name: "repo", type: "module" }));
  write("vite.config.ts", config);
  for (const [file, text] of Object.entries(files)) write(file, text);
  fs.mkdirSync(path.join(dir, "node_modules", "@camocado"), { recursive: true });
  fs.symlinkSync(packageDir, path.join(dir, "node_modules", "@camocado", "oxlint"));
  fs.symlinkSync(
    fs.realpathSync(path.join(packageDir, "node_modules", "vite-plus")),
    path.join(dir, "node_modules", "vite-plus"),
  );
  const { status, stdout, stderr } = spawnSync("vp", ["lint", "-f", "json", "packages", "apps"], {
    cwd: dir,
    encoding: "utf8",
  });
  // A run that failed to start prints why instead of a report.
  const report = ((): Report => {
    try {
      return JSON.parse(stdout);
    } catch {
      throw new Error(`vp lint gave no report:\n${stdout}${stderr}`);
    }
  })();
  const problems = report.diagnostics
    .map(({ filename, code, message, help, labels }) => ({
      file: filename,
      line: labels[0]?.span.line ?? 0,
      ...(code === undefined ? {} : { rule: code }),
      message,
      ...(help === undefined ? {} : { help }),
    }))
    .toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  expect({ status, stderr }).toEqual({ status: problems.length === 0 ? 0 : 1, stderr: "" });
  return problems satisfies ReadonlyArray<Problem>;
};

/**
 * What `rule` reports about `code`, in `file`, by line, message and help, when
 * a Repo's config sets it to `["error", <options>]`, with `options` an
 * expression over this package's `module`, imported as its namespace.
 */
export const reportsOf = (options: {
  readonly module: string;
  readonly rule: string;
  readonly options: string;
  readonly file: string;
  readonly code: string;
}) =>
  lint(
    `import * as ${options.module} from "@camocado/oxlint/${options.module}";\nexport default { lint: { plugins: [], rules: { "${options.rule}": ["error", ${options.options}] } } };\n`,
    { [options.file]: options.code },
  ).map(({ line, message, help }) => ({ line, message, help }));
