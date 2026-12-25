import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Path, Schema, String as Str, pipe } from "effect";

/** @hime5 vpa-dependencies.test.renovate-preset.preset */
const PRESET = new URL("../renovate.json", import.meta.url);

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

/** @hime5 vpa-dependencies.test.renovate-preset.sha256-length */
const SHA256_LENGTH = 64;

const sha256 = (digit: string): string => Str.repeat(SHA256_LENGTH)(digit);

/** @hime5 vpa-dependencies.test.renovate-preset.settings */
const SETTINGS = Arr.join(
  [
    "export default defineConfig({",
    "  dependencies: {",
    '    "acme/demo": {',
    '      version: "1.2.3",',
    '      bin: ["demo"],',
    "      assets: {",
    '        "linux-x64": "demo-{version}-linux.tar.gz",',
    '        "darwin-arm64": "demo-{version}-mac.tar.gz",',
    "      },",
    "      sha256: {",
    `        "linux-x64": "${sha256("1")}",`,
    `        "darwin-arm64": "${sha256("2")}",`,
    "      },",
    "    },",
    '    "acme/plain": { version: "0.1.0", bin: ["plain"] },',
    '    "acme/tagged": {',
    '      version: "4.0.0",',
    '      base: "https://github.com/acme/tagged/releases/download/tagged-{version}",',
    '      assets: { "linux-x64": "tagged.tar.gz" },',
    `      sha256: { "linux-x64": "${sha256("3")}" },`,
    "    },",
    `    "acme/short": { version: "2.0.0", sha256: { "linux-x64": "${sha256("4")}" } },`,
    "    dotnet: {",
    '      version: "11.0.100",',
    '      base: "https://builds.dotnet.microsoft.com/dotnet/Sdk/{version}",',
    '      assets: { "linux-x64": "dotnet-sdk-{version}-linux-x64.tar.gz" },',
    "    },",
    "  },",
    "});",
    "",
  ],
  "\n",
);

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

const raisedBy = ({ matchStrings, datasourceTemplate }: Manager): readonly string[] =>
  pipe(
    foundIn(matchStrings)({ text: SETTINGS, values: [datasourceTemplate] }),
    Arr.map(({ values }) => Arr.join(values, " ")),
  );

/** @hime5 vpa-dependencies.test.renovate-preset.raises-values-before-versions */
const raisesValuesBeforeVersions = Effect.gen(function* raisesValuesBeforeVersions() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = yield* path.fromFileUrl(PRESET);
  const text = yield* fs.readFileString(file);
  const { customManagers } = yield* Schema.decodeEffect(PresetSchema)(text);
  deepStrictEqual(pipe(customManagers, Arr.flatMap(raisedBy)), [
    `github-release-attachments acme/demo 1.2.3 ${sha256("1")}`,
    `github-release-attachments acme/demo 1.2.3 ${sha256("2")}`,
    `github-release-attachments acme/short 2.0.0 ${sha256("4")}`,
    "github-releases acme/demo 1.2.3",
    "github-releases acme/plain 0.1.0",
    "github-releases acme/tagged 4.0.0",
    "github-releases acme/short 2.0.0",
    "dotnet-version 11.0.100",
  ]);
});

layer(fixtureLayer)("the Renovate preset", (it) => {
  it.effect(
    "finds each sha256 of a GitHub release in a rule before the one for its version",
    () => raisesValuesBeforeVersions,
  );
});
