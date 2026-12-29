#!/usr/bin/env node
/**
 * The executable: the CLI in `Cli.ts`, run on Node.
 *
 * @since 1.0.0
 */
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Command from "effect/cli/Command";
import packageJson from "../package.json" with { type: "json" };
import { cli } from "./Cli.ts";

Command.run(cli, { version: packageJson.version }).pipe(
  Effect.provide(CliKit.layer().pipe(Layer.provideMerge(NodeServices.layer))),
  NodeRuntime.runMain(CliKit.runMainOptions),
);
