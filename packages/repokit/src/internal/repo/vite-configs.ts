import { Effect, Path } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";

/**
 * The package-local config from which Pack builds a public CLI.
 * @internal
 */
export const FILE = "vite.config.ts";

// Vite+ Pack looks for these in order.
const configurations = [
  "vite.config.js",
  "vite.config.mjs",
  FILE,
  "vite.config.cjs",
  "vite.config.mts",
  "vite.config.cts",
];
const managed = "// rk writes and keeps this file.";
const esmEntry = "vite.config.mjs";
const esmForwarder = `${managed}\nexport { default } from "./${FILE}";\n`;
const settingsImport =
  /^import\s+userConfig\s+from\s+["']\.\/(vite\.settings(?:-\d+)?\.[cm]?[jt]s)["'];?\s*$/m;

/** Composes the package settings with the managed Pack block. */
const withSettings = (template: string, name: string): string =>
  template
    .replace(
      'import type { PackUserConfig } from "vite-plus/pack";',
      `import type { ConfigEnv, ViteUserConfigExport } from "vite-plus";
import type { PackUserConfig } from "vite-plus/pack";
import userConfig from "./${name}";`,
    )
    .replace(
      "export default config;",
      `const withPack = (settings: ViteUserConfigExport) => async (env: ConfigEnv) => ({
  ...(await (typeof settings === "function" ? settings(env) : settings)),
  get pack() {
    return config.pack;
  },
});

export default withPack(userConfig);`,
    );

/** A sibling filename for the settings, reusing an identical copy on retry. */
const settingsFile = Effect.fnUntraced(function* (options: {
  readonly dir: string;
  readonly extension: string;
  readonly source: string;
}) {
  const { dir, extension, source } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  for (let index = 1; ; index++) {
    const name = `vite.settings${index === 1 ? "" : `-${index}`}${extension}`;
    const file = path.join(dir, name);
    if (!(yield* draft.exists(file)) || (yield* draft.readFileString(file)) === source) {
      return { name, file };
    }
  }
});

/** Allows the TypeScript wrapper to import existing JavaScript Vite settings. */
const keepSettingsDeclaration = Effect.fnUntraced(function* (settings: string) {
  const file = settings.replace(/\.([cm]?)js$/, ".d.$1ts");
  if (file === settings) return;
  const draft = yield* Draft.Draft;
  if (yield* draft.exists(file)) return;
  yield* draft.writeFileString(
    file,
    `import type { ViteUserConfigExport } from "vite-plus";

declare const settings: ViteUserConfigExport;
export default settings;
`,
  );
});

/**
 * Gives a CLI its Pack config while retaining its existing Vite settings.
 * Returns false when the configuration needs a decision.
 * @internal
 */
export const keep = Effect.fn("ViteConfigs.keep")(function* (options: {
  readonly dir: string;
  readonly template: string;
}) {
  const { dir, template } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const findings = yield* Findings.Findings;
  const file = path.join(dir, FILE);
  const sources = yield* Effect.forEach(configurations, (name) =>
    Effect.gen(function* () {
      const current = path.join(dir, name);
      if (!(yield* draft.exists(current))) return undefined;
      const text = yield* draft.readFileString(current);
      return name === esmEntry && text === esmForwarder ? undefined : { name, current, text };
    }),
  );
  const existing = sources.filter((source) => source !== undefined);
  const own = existing.find(({ name, text }) => name === FILE && text.startsWith(managed));
  const settings = own === undefined ? undefined : settingsImport.exec(own.text)?.[1];
  if (own !== undefined && settings === undefined && /\buserConfig\b/.test(own.text)) {
    yield* findings.report({
      location: file,
      problem: "the Pack config imports unrecognized Vite settings",
      fix: Findings.manual("restore the generated Vite settings import"),
    });
    return false;
  }

  const saved = settings === undefined ? undefined : path.join(dir, settings);
  if (saved !== undefined && !(yield* draft.exists(saved))) {
    yield* findings.report({
      location: saved,
      problem: "the CLI's Vite settings file is missing",
      fix: Findings.manual("restore the Vite settings file imported by the Pack config"),
    });
    return false;
  }

  // If an earlier run saved the settings and stopped before retiring the old
  // entry, finish that migration using the already selected settings.
  const savedText = saved === undefined ? undefined : yield* draft.readFileString(saved);
  const pending = existing.filter(
    ({ name, text }) =>
      name !== FILE && text === savedText && settings?.endsWith(path.extname(name)),
  );
  const active = existing.filter((source) => !pending.includes(source));
  if (active.length > 1) {
    yield* findings.report({
      location: file,
      problem: "a public CLI has more than one Vite config",
      fix: Findings.manual(
        "consolidate the Vite settings into one config, then run rk pkg check --fix",
      ),
    });
    return false;
  }

  const source = active[0];
  if (source === undefined) {
    yield* findings.fix("a public CLI has no Pack config", draft.writeFileString(file, template));
    return true;
  }
  if (own !== undefined) {
    yield* findings.fix(
      "the Pack config isn't the one rk writes",
      Effect.gen(function* () {
        if (saved !== undefined) yield* keepSettingsDeclaration(saved);
        yield* draft.writeFileString(
          file,
          settings === undefined ? template : withSettings(template, settings),
        );
        for (const { name, current } of pending) {
          if (name !== esmEntry) yield* draft.remove(current);
        }
        if (settings?.endsWith(".mjs") || settings?.endsWith(".mts")) {
          yield* draft.writeFileString(path.join(dir, esmEntry), esmForwarder);
        }
      }),
    );
    return true;
  }

  const previous = yield* settingsFile({
    dir,
    extension: path.extname(source.current),
    source: source.text,
  });
  yield* findings.fix(
    "a public CLI needs a Pack block alongside its Vite settings",
    Effect.gen(function* () {
      yield* draft.writeFileString(previous.file, source.text);
      yield* keepSettingsDeclaration(previous.file);
      yield* draft.writeFileString(file, withSettings(template, previous.name));
      if (source.name !== FILE && source.name !== esmEntry) yield* draft.remove(source.current);
      // Vite chooses its module format from its entry point. A CommonJS
      // package can use an ESM config containing top-level await.
      if (previous.name.endsWith(".mjs") || previous.name.endsWith(".mts")) {
        yield* draft.writeFileString(path.join(dir, esmEntry), esmForwarder);
      }
    }),
  );
  return true;
});
