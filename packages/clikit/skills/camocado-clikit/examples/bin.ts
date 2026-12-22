/**
 * The entry point: the CLI on Node, over the disk. Bundled, it is the file a
 * CLI's Vite config names as its entry, `src/bin.ts`.
 */
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Draft from "@camocado/clikit/Draft";
import { program } from "./todo.ts";

program(Draft.layerFileSystem).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
