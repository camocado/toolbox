#!/usr/bin/env node
/**
 * The executable: the command in `internal/cli.ts`, run on Node.
 *
 * @since 1.0.0
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import * as CliKit from "@camocado/clikit/CliKit";
import { Effect, Layer } from "effect";
import { Command } from "effect/cli";
import packageJson from "../package.json" with { type: "json" };
import { cli } from "./internal/cli.ts";

Command.run(cli, { version: packageJson.version }).pipe(
  Effect.provide(CliKit.layer().pipe(Layer.provideMerge(NodeServices.layer))),
  NodeRuntime.runMain,
);
