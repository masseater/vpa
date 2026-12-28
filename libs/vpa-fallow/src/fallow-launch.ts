import { stripVTControlCharacters } from "node:util";

import { toolFailed } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";
import { ChildProcess } from "effect/process";

import { readRan } from "./fallow-report.ts";
import type { Ran, Read } from "./fallow-report.ts";
import type { Settings } from "./settings.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-fallow.fallow-launch.runs */
const RUNS: readonly (readonly string[])[] = [
  ["--skip-analyses", "health"],
  ["dead-code", "--no-production"],
  ["architecture", "--no-production"],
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

const textOf = (
  bytes: Stream.Stream<Uint8Array, PlatformError.PlatformError>,
): Effect.Effect<string, PlatformError.PlatformError> =>
  bytes.pipe(Stream.decodeText, Stream.mkString, Effect.map(stripVTControlCharacters));

const unreadable = ({ command, code, said }: Ran): ToolError =>
  toolFailed("fallow")(`${command} exited with ${String(code)}.\n${Str.trim(said)}`);

const readBy =
  ({ root, launcher, directory, configFile }: Place) =>
  (args: readonly string[], index: number): Effect.Effect<Read, ToolError, ToolServices> =>
    Effect.gen(function* launch() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const reportFile = path.join(directory, `${String(index)}.json`);
      const handle = yield* ChildProcess.make(
        process.execPath,
        [launcher, ...args, ...REPORTING, "--config", configFile, "--json-file", reportFile],
        { cwd: root, env: ENVIRONMENT, extendEnv: true, stdin: "ignore" },
      );
      const [sarif, said, code] = yield* Effect.all(
        [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
        { concurrency: "unbounded" },
      );
      const report = yield* fs.readFileString(reportFile).pipe(Effect.orElseSucceed(() => ""));
      const ran = {
        command: Arr.join(["fallow", ...args], " "),
        code: Number(code),
        sarif,
        report,
        said: pipe(said, Str.replaceAll(configFile, CONFIG_NAME)),
      };
      return yield* Effect.fromOption(readRan(ran)).pipe(Effect.mapError(() => unreadable(ran)));
    }).pipe(Effect.scoped);

const placeFor = ({
  root,
  launcher,
  settings,
}: Launch): Effect.Effect<Place, ToolError, ToolServices | Scope.Scope> =>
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
export const readsOf = (launch: Launch): Effect.Effect<readonly Read[], ToolError, ToolServices> =>
  placeFor(launch).pipe(
    Effect.flatMap((place) => Effect.forEach(RUNS, readBy(place), { concurrency: "unbounded" })),
    Effect.scoped,
  );

/** @internal */
export const exitCodeOf = (
  launch: Launch,
  given: readonly string[],
): Effect.Effect<number, ToolError, ToolServices> =>
  Effect.gen(function* passThrough() {
    const { root, launcher, configFile } = yield* placeFor(launch);
    const handle = yield* ChildProcess.make(
      process.execPath,
      [launcher, ...given, "--config", configFile],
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
