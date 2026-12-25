import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { TOOLS } from "./renovate-preset.test.fixture.ts";
import { SettingsSchema } from "./settings.ts";
import type { Settings } from "./settings.ts";

/** @hime5 vpa-dependencies.test.renovate-preset.preset */
const PRESET = new URL("../renovate.json", import.meta.url);

/** @hime5 vpa-dependencies.test.renovate-preset.source-of-the-tools */
const SOURCE_OF_THE_TOOLS = new URL("./renovate-preset.test.fixture.ts", import.meta.url);

/** @hime5 vpa-dependencies.test.renovate-preset.manager-schema */
const ManagerSchema = Schema.Struct({
  matchStrings: Schema.Array(Schema.String),
  datasourceTemplate: Schema.String,
});

/** @hime5 vpa-dependencies.test.renovate-preset.preset-schema */
const PresetSchema = Schema.Struct({ customManagers: Schema.Array(ManagerSchema) }).pipe(
  Schema.fromJsonString,
);

type Manager = typeof ManagerSchema.Type;

/** @hime5 vpa-dependencies.test.renovate-preset.found */
interface Found {
  readonly text: string;
  readonly values: readonly string[];
}

const matchesOf = (pattern: string, { text, values }: Found): readonly Found[] => {
  const everywhere = Str.matchAll(new RegExp(pattern, "gu"));
  return pipe(
    Arr.fromIterable(everywhere(text)),
    Arr.map(([whole, ...groups]) => ({ text: whole, values: Arr.appendAll(values, groups) })),
  );
};

const foundIn =
  (patterns: readonly string[]) =>
  (found: Found): readonly Found[] =>
    Arr.matchLeft(patterns, {
      onEmpty: () => [found],
      onNonEmpty: (pattern, inner) => pipe(matchesOf(pattern, found), Arr.flatMap(foundIn(inner))),
    });

const raisedIn =
  (text: string) =>
  ({ matchStrings, datasourceTemplate }: Manager): readonly string[] =>
    pipe(
      foundIn(matchStrings)({ text, values: [datasourceTemplate] }),
      Arr.map(({ values }) => Arr.join(values, " ")),
    );

const valuesOf = (tools: Settings): readonly string[] =>
  pipe(
    Rec.toEntries(tools),
    Arr.filter(([, { base }]) => Option.isNone(Option.fromUndefinedOr(base))),
    Arr.flatMap(([name, { version, sha256 = {} }]) =>
      pipe(
        Rec.values(sha256),
        Arr.map((value) => `github-release-attachments ${name} ${version} ${value}`),
      ),
    ),
  );

const versionsOf = ({ dotnet, ...others }: Settings): readonly string[] => [
  ...pipe(
    Rec.toEntries(others),
    Arr.map(([name, { version }]) => `github-releases ${name} ${version}`),
  ),
  ...pipe(
    Arr.fromOption(Option.fromUndefinedOr(dotnet)),
    Arr.map(({ version }) => `dotnet-version ${version}`),
  ),
];

const textAt = (url: URL): Effect.Effect<string, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = yield* path.fromFileUrl(url);
    return yield* fs.readFileString(file);
  }).pipe(Effect.orDie);

/** @hime5 vpa-dependencies.test.renovate-preset.raises-what-the-settings-hold */
const raisesWhatTheSettingsHold = Effect.gen(function* raisesWhatTheSettingsHold() {
  const tools = yield* Schema.decodeUnknownEffect(SettingsSchema)(TOOLS);
  const source = yield* textAt(SOURCE_OF_THE_TOOLS);
  const preset = yield* textAt(PRESET);
  const { customManagers } = yield* Schema.decodeEffect(PresetSchema)(preset);
  const raised = pipe(customManagers, Arr.flatMap(raisedIn(source)));
  deepStrictEqual(raised, [...valuesOf(tools), ...versionsOf(tools)]);
});

layer(fixtureLayer)("the Renovate preset", (it) => {
  it.effect(
    "finds each sha256 of a GitHub release and then each version, as the settings hold them",
    () => raisesWhatTheSettingsHold,
  );
});
