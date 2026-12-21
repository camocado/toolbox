/* oxlint-disable camocado/no-internal-imports -- The JSON Schema repokit ships matches the Effect Schema it comes from, which no run of rk shows. */
import { expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import * as Settings from "#src/internal/repo/settings";
import shipped from "../settings.schema.json" with { type: "json" };

it("the JSON Schema repokit ships is the settings file's Effect Schema", () => {
  const { schema, definitions } = Schema.toJsonSchemaDocument(Settings.File);
  // On a mismatch, bring settings.schema.json in line with the Effect Schema, which decodes the file.
  expect(shipped).toEqual({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "repokit settings",
    ...schema,
  });
  expect(definitions).toEqual({});
});
