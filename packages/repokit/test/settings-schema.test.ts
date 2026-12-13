import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import * as Settings from "#src/internal/repo/Settings";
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
