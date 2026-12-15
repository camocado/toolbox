/**
 * The flag of each setting, declared once for the commands that take them.
 */
import { Flag } from "effect/cli";
import * as Settings from "../repo/settings.ts";

/**
 * A flag for each setting, by its key, `whenOmitted` ending each description
 * with what the command does without it.
 *
 * @internal
 */
export const make = (whenOmitted: string) => {
  const flag = (options: {
    readonly name: string;
    readonly metavar: string;
    readonly description: string;
  }) =>
    Flag.String(options.name).pipe(
      Flag.withMetavar(options.metavar),
      Flag.withDescription(`${options.description} (${whenOmitted})`),
      Flag.optional,
    );
  return {
    privateScope: flag({
      name: "private-scope",
      metavar: "scope",
      description: "Scope private packages are named under",
    }),
    publicScope: flag({
      name: "public-scope",
      metavar: "scope",
      description: "Scope public packages publish under",
    }),
    workspaces: Flag.String("workspaces").pipe(
      Flag.withMetavar("pattern"),
      Flag.withDescription(
        `Workspace pattern whose packages rk may change, given once for each (${whenOmitted})`,
      ),
      Flag.atLeast(0),
    ),
    aiDocs: flag({
      name: "ai-docs",
      metavar: "patterns",
      description:
        'Glob patterns for the folders of AI docs, quoted as one and split on spaces, or "" for none',
    }),
  };
};

/**
 * A flag for each compiler setting, which only `config` takes: `init` finds
 * them in the root `package.json`. Each is kept when omitted.
 *
 * @internal
 */
export const compiler = {
  tsCompiler: Flag.Literals("ts-compiler", Settings.TsCompiler.literals).pipe(
    Flag.withDescription("TypeScript compiler the Repo builds and checks with (kept when omitted)"),
    Flag.optional,
  ),
  effectTsGo: Flag.Boolean("effect-tsgo").pipe(
    Flag.withDescription(
      "Run checks' compiler through effect-tsgo, or --no-effect-tsgo to run it alone (kept when omitted)",
    ),
    Flag.optional,
  ),
};
