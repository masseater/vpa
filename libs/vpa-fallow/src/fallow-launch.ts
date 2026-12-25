import { stripVTControlCharacters } from "node:util";

import { toolFailed } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import {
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
import type { PlatformError } from "effect";
import { ChildProcess } from "effect/process";

import { EVERY_FILE, commandOf, readRan } from "./fallow-report.ts";
import type { Ran, Read } from "./fallow-report.ts";
import type { Settings } from "./settings.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/**
 * @hime5 vpa-fallow.fallow-launch.runs
 * @internal
 */
export const RUNS: readonly (readonly string[])[] = [
  ["--skip", "health"],
  ["dead-code", EVERY_FILE],
  ["health", "--complexity", "--coverage-gaps", "--css"],
  ["security"],
];

/** @hime5 vpa-fallow.fallow-launch.reporting */
const REPORTING = ["--fail-on-issues", "--quiet", "--format", "sarif"];

/** @hime5 vpa-fallow.fallow-launch.overrides */
const OVERRIDES = [
  "FALLOW_COVERAGE",
  "FALLOW_COVERAGE_ROOT",
  "FALLOW_DIFF_FILE",
  "FALLOW_PRODUCTION",
  "FALLOW_PRODUCTION_DEAD_CODE",
  "FALLOW_PRODUCTION_DUPES",
  "FALLOW_PRODUCTION_HEALTH",
  "FALLOW_TYPE_AWARE",
  "FALLOW_TYPE_AWARE_PROJECTS",
  "FALLOW_TYPE_AWARE_REQUIRE",
];

/** @hime5 vpa-fallow.fallow-launch.environment */
const ENVIRONMENT = {
  ...Rec.fromIterableWith(OVERRIDES, (name) => [
    name,
    Option.getOrUndefined(Option.none<string>()),
  ]),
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

const unreadable = (ran: Ran): ToolError =>
  toolFailed("fallow")(`${commandOf(ran)} exited with ${String(ran.code)}.\n${Str.trim(ran.said)}`);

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
        args,
        code: Number(code),
        sarif,
        report,
        said: pipe(said, Str.replaceAll(configFile, CONFIG_NAME)),
      };
      return yield* Effect.fromOption(readRan(ran)).pipe(Effect.mapError(() => unreadable(ran)));
    }).pipe(Effect.scoped);

/** @internal */
export const readsOf = (
  { root, launcher, settings }: Launch,
  runs: readonly Read["args"][],
): Effect.Effect<readonly Read[], ToolError, ToolServices> =>
  Effect.gen(function* reads() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-fallow-" });
    const configFile = path.join(directory, CONFIG_FILE);
    const config = yield* Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(
      settings,
    ).pipe(Effect.orDie);
    yield* fs.writeFileString(configFile, config);
    return yield* Effect.forEach(runs, readBy({ root, launcher, directory, configFile }), {
      concurrency: "unbounded",
    });
  }).pipe(Effect.scoped);
