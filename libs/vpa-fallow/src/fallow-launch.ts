import { stripVTControlCharacters } from "node:util";

import { toolFailed } from "@r_masseater/vpa";
import {
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
} from "effect";
import type { PlatformError, Scope } from "effect";
import { ChildProcess } from "effect/process";

import { EVERY_FILE } from "./every-file.ts";
import { withConfig } from "./fallow-capabilities.ts";
import type { Capabilities } from "./fallow-capabilities.ts";
import { commandLineOf, readRan } from "./read-report/index.ts";
import type { Ran, Read } from "./read-report/index.ts";
import type { Settings } from "./settings.ts";
import type { ToolError, ToolServices } from "./tool-types.ts";

/**
 * @hime5 vpa-fallow.fallow-launch.runs
 * @internal
 */
export const RUNS: readonly (readonly string[])[] = [
  ["--skip-analyses", "health"],
  ["dead-code", EVERY_FILE],
  ["architecture", EVERY_FILE],
  ["health", "--complexity", "--coverage-gaps", "--css"],
  ["security"],
];

/** @hime5 vpa-fallow.fallow-launch.reporting */
const REPORTING = ["--fail-on-findings", "--quiet", "--format", "sarif"];

/** @hime5 vpa-fallow.fallow-launch.overrides */
const OVERRIDES = [
  "FALLOW_COVERAGE",
  "FALLOW_COVERAGE_ROOT",
  "FALLOW_DIFF_FILE",
  "FALLOW_PRODUCTION",
  "FALLOW_PRODUCTION_DEAD_CODE",
  "FALLOW_PRODUCTION_DUPLICATION",
  "FALLOW_PRODUCTION_HEALTH",
  "FALLOW_TYPE_AWARE",
  "FALLOW_TYPE_AWARE_PROJECTS",
  "FALLOW_TYPE_AWARE_REQUIRE",
];

/** @hime5 vpa-fallow.fallow-launch.without-overrides */
const WITHOUT_OVERRIDES = Rec.fromIterableWith(OVERRIDES, (name) => [
  name,
  Option.getOrUndefined(Option.none<string>()),
]);

/** @hime5 vpa-fallow.fallow-launch.environment */
const ENVIRONMENT = {
  ...WITHOUT_OVERRIDES,
  RUST_LOG: "fallow_config=warn,fallow_core=warn",
};

/** @hime5 vpa-fallow.fallow-launch.launcher */
const LAUNCHER = "node_modules/fallow/bin/fallow";

/** @hime5 vpa-fallow.fallow-launch.config-file */
const CONFIG_FILE = ".fallowrc.json";

/** @hime5 vpa-fallow.fallow-launch.config-name */
const CONFIG_NAME = "the fallow key of vite.config.ts";

/** @hime5 vpa-fallow.fallow-launch.place */
interface Place {
  readonly root: string;
  readonly launcher: string;
  readonly directory: string;
  readonly configFile: string;
}

/** @hime5 vpa-fallow.fallow-launch.launch */
export interface Launch {
  readonly root: string;
  readonly launcher: string;
  readonly settings: Settings;
}

/** @hime5 vpa-fallow.fallow-launch.ended */
interface Ended {
  readonly code: number;
  readonly printed: string;
  readonly said: string;
}

/** @internal */
export const launchIn = (
  root: string,
  settings: Settings,
): Effect.Effect<Option.Option<Launch>, ToolError, ToolServices> =>
  Effect.gen(function* find() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const launcher = path.join(root, LAUNCHER);
    const isInstalled = yield* fs.exists(launcher);
    return Option.liftPredicate({ root, launcher, settings }, () => isInstalled);
  });

const textOf = (
  bytes: Stream.Stream<Uint8Array, PlatformError.PlatformError>,
): Effect.Effect<string, PlatformError.PlatformError> =>
  bytes.pipe(Stream.decodeText, Stream.mkString, Effect.map(stripVTControlCharacters));

/** @internal */
export const unreadable = (ran: Pick<Ran, "args" | "code" | "said">): ToolError =>
  toolFailed("fallow")(
    `${commandLineOf(ran)} exited with ${String(ran.code)}.\n${Str.trim(ran.said)}`,
  );

/** @internal */
export const placeFor = ({
  root,
  launcher,
  settings,
}: Launch): Effect.Effect<Place, ToolError, Scope.Scope | ToolServices> =>
  Effect.gen(function* place() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-fallow-" });
    const configFile = path.join(directory, CONFIG_FILE);
    const config = yield* Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(
      settings,
    ).pipe(Effect.orDie);
    yield* fs.writeFileString(configFile, config);
    return { root, launcher, directory, configFile };
  });

/** @internal */
export const launched = (
  { root, launcher, configFile }: Place,
  args: readonly string[],
): Effect.Effect<Ended, ToolError, ToolServices> =>
  Effect.gen(function* launch() {
    const handle = yield* ChildProcess.make(process.execPath, [launcher, ...args], {
      cwd: root,
      env: ENVIRONMENT,
      extendEnv: true,
      stdin: "ignore",
    });
    const [printed, said, code] = yield* Effect.all(
      [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
      { concurrency: "unbounded" },
    );
    const withoutPlace = Str.replaceAll(configFile, CONFIG_NAME);
    return { code: Number(code), printed: withoutPlace(printed), said: withoutPlace(said) };
  }).pipe(Effect.scoped);

/** @internal */
export const exitCodeOf = (
  launch: Launch,
  capabilities: Capabilities,
  given: readonly string[],
): Effect.Effect<number, ToolError, ToolServices> =>
  Effect.gen(function* passThrough() {
    const { root, launcher, configFile } = yield* placeFor(launch);
    const handle = yield* ChildProcess.make(
      process.execPath,
      [launcher, ...withConfig(capabilities, configFile)(given)],
      {
        cwd: root,
        env: WITHOUT_OVERRIDES,
        extendEnv: true,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    const code = yield* handle.exitCode;
    return Number(code);
  }).pipe(Effect.scoped);

const readBy =
  (place: Place) =>
  (args: readonly string[], index: number): Effect.Effect<Read, ToolError, ToolServices> =>
    Effect.gen(function* read() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const reportFile = path.join(place.directory, `${String(index)}.json`);
      const files = ["--config", place.configFile, "--json-file", reportFile];
      const { code, printed, said } = yield* launched(place, [...args, ...REPORTING, ...files]);
      const report = yield* fs.readFileString(reportFile).pipe(Effect.orElseSucceed(() => ""));
      const ran = { args, code, sarif: printed, report, said };
      return yield* Effect.fromOption(readRan(ran)).pipe(Effect.mapError(() => unreadable(ran)));
    });

/** @internal */
export const readsOf = (
  launch: Launch,
  runs: readonly Read["args"][],
): Effect.Effect<readonly Read[], ToolError, ToolServices> =>
  placeFor(launch).pipe(
    Effect.flatMap((place) => Effect.forEach(runs, readBy(place), { concurrency: "unbounded" })),
    Effect.scoped,
  );
