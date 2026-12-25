import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { checksFailed, loadConfig } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Exit,
  FileSystem,
  Option,
  Path,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";

import { SettingsSchema } from "#/settings.ts";

import { planTools } from "./plan.ts";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.planned-url */
interface PlannedUrl {
  readonly url: string;
  readonly bins: readonly string[];
}

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.grade */
interface Grade {
  readonly linux: readonly PlannedUrl[];
  readonly windows: readonly PlannedUrl[];
  readonly error: string;
}

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.expected-linux-url */
const EXPECTED_LINUX_URL =
  "https://builds.dotnet.microsoft.com/dotnet/Sdk/11.0.100/dotnet-sdk-11.0.100-linux-x64.tar.gz";

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.correct */
const CORRECT = Arr.join(
  [
    "export default {",
    "  dependencies: {",
    "    dotnet: {",
    '      version: "11.0.100",',
    '      base: "https://builds.dotnet.microsoft.com/dotnet/Sdk/{version}",',
    "      assets: {",
    '        "linux-x64": "dotnet-sdk-{version}-linux-x64.tar.gz",',
    '        "darwin-arm64": "dotnet-sdk-{version}-osx-arm64.tar.gz",',
    "      },",
    "    },",
    "  },",
    "};",
    "",
  ],
  "\n",
);

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.without-assets */
const WITHOUT_ASSETS = Arr.join(
  [
    "export default {",
    "  dependencies: {",
    "    dotnet: {",
    '      version: "11.0.100",',
    '      base: "https://builds.dotnet.microsoft.com/dotnet/Sdk/{version}",',
    "    },",
    "  },",
    "};",
    "",
  ],
  "\n",
);

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.bin-as-string */
const BIN_AS_STRING = Arr.join(
  [
    "export default {",
    "  dependencies: {",
    "    dotnet: {",
    '      version: "11.0.100",',
    '      base: "https://builds.dotnet.microsoft.com/dotnet/Sdk/{version}",',
    '      bin: "dotnet",',
    '      assets: { "linux-x64": "dotnet-sdk-{version}-linux-x64.tar.gz" },',
    "    },",
    "  },",
    "};",
    "",
  ],
  "\n",
);

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.sha256-length */
const SHA256_LENGTH = 64;

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.value-for-linux-only */
const VALUE_FOR_LINUX_ONLY = Str.replace(
  "      },\n    },\n",
  `      },\n      sha256: { "linux-x64": "${Str.repeat(SHA256_LENGTH)("7")}" },\n    },\n`,
)(CORRECT);

const planOn = (
  tools: unknown,
  platform: string,
): Effect.Effect<Exit.Exit<readonly PlannedUrl[], VpaError>> =>
  Schema.decodeUnknownEffect(SettingsSchema)(tools).pipe(
    Effect.mapError((issue) => checksFailed(`vite.config "dependencies": ${issue.message}`)),
    Effect.flatMap(planTools(platform)),
    Effect.map(
      Arr.map((planned): PlannedUrl => ({
        url: Option.getOrElse(planned.url, () => ""),
        bins: planned.bins,
      })),
    ),
    Effect.exit,
  );

const plannedOf = (exit: Exit.Exit<readonly PlannedUrl[], VpaError>): readonly PlannedUrl[] =>
  Exit.match(exit, { onSuccess: (planned) => planned, onFailure: () => [] });

const grade = (
  viteConfig: string,
): Effect.Effect<Grade, never, FileSystem.FileSystem | Path.Path | Scope.Scope> =>
  Effect.gen(function* gradeSolution() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs
      .makeTempDirectoryScoped({ prefix: "vpa-tools-task-" })
      .pipe(Effect.orDie);
    yield* fs.writeFileString(path.join(root, "vite.config.ts"), viteConfig).pipe(Effect.orDie);
    const config = yield* loadConfig(root).pipe(Effect.orDie);
    const linux = yield* planOn(config.values["dependencies"], "linux-x64");
    const windows = yield* planOn(config.values["dependencies"], "win32-x64");
    return {
      linux: plannedOf(linux),
      windows: plannedOf(windows),
      error: pipe(
        [linux, windows],
        Arr.filter(Exit.isFailure),
        Arr.map((exit) => String(exit.cause)),
        Arr.join("\n"),
      ),
    };
  });

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.plans-dotnet */
const plansDotnet = Effect.gen(function* plansDotnet() {
  const result = yield* grade(CORRECT);
  deepStrictEqual(result.linux, [{ url: EXPECTED_LINUX_URL, bins: ["dotnet"] }]);
  deepStrictEqual(result.windows, []);
  deepStrictEqual(result.error, "");
});

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.fails-without-assets */
const failsWithoutAssets = Effect.gen(function* failsWithoutAssets() {
  const result = yield* grade(WITHOUT_ASSETS);
  deepStrictEqual(result.linux, []);
  assertTrue(Str.includes('needs "assets"')(result.error));
});

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.fails-with-string-bin */
const failsWithStringBin = Effect.gen(function* failsWithStringBin() {
  const result = yield* grade(BIN_AS_STRING);
  deepStrictEqual(result.linux, []);
  assertTrue(Str.includes('vite.config "dependencies"')(result.error));
  assertFalse(Str.includes('needs "assets"')(result.error));
});

/** @hime5 vpa-dependencies.test.install-tools-skill-tasks.fails-without-a-value */
const failsWithoutAValue = Effect.gen(function* failsWithoutAValue() {
  const result = yield* grade(VALUE_FOR_LINUX_ONLY);
  deepStrictEqual(result.linux, []);
  assertTrue(
    Str.includes('dotnet names darwin-arm64 in only one of "assets" and "sha256"')(result.error),
  );
});

layer(fixtureLayer)("skill task: install-cli-tools", (it) => {
  it.effect(
    "plans the .NET SDK from its own download site and skips other platforms",
    () => plansDotnet,
  );

  it.effect("fails when a tool outside GitHub releases has no assets", () => failsWithoutAssets);

  it.effect("fails when bin is a string", () => failsWithStringBin);

  it.effect("fails on Linux when sha256 leaves out a platform of assets", () => failsWithoutAValue);
});
