import { userInfo } from "node:os";

import { run } from "@r_masseater/node-repo/process";
import { startsWithAny } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Path,
  Schedule,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { OS } from "#/operating-system.ts";

type VpaError = ReturnType<typeof checksFailed>;

type CommandFailed = Effect.Error<ReturnType<typeof run>>;

/** @hime5 vpa-dependencies.linux-packages.file */
const PACKAGES_FILE = ".github/linux-packages.txt";

/** @hime5 vpa-dependencies.linux-packages.root-user */
const ROOT_USER = 0;

/** @hime5 vpa-dependencies.linux-packages.command-not-found */
const COMMAND_NOT_FOUND = 127;

/** @hime5 vpa-dependencies.linux-packages.unattended */
const UNATTENDED = ["env", "DEBIAN_FRONTEND=noninteractive", "LC_ALL=C"];

/** @hime5 vpa-dependencies.linux-packages.held-lock */
const HELD_LOCK = "Could not get lock";

/** @hime5 vpa-dependencies.linux-packages.lock-retries */
const LOCK_RETRIES = 60;

/**
 * @hime5 vpa-dependencies.linux-packages.services
 * @internal
 */
export type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path;

/**
 * @hime5 vpa-dependencies.linux-packages.install-error
 * @internal
 */
export type InstallError = VpaError | PlatformError.PlatformError;

/** @internal */
export const packagesOf = (text: string): readonly string[] =>
  pipe(Str.split(text, "\n"), Arr.map(Str.trim), Arr.filter(Str.isNonEmpty));

const onLinuxOutsideCi: Effect.Effect<boolean> = Config.option(Config.String("CI")).pipe(
  Effect.map((ci) => process.platform === OS.linux && Option.isNone(ci)),
  Effect.orElseSucceed(() => false),
);

const elevated = (command: readonly string[]): readonly string[] => {
  if (userInfo().uid === ROOT_USER) {
    return command;
  }
  return ["sudo", "-n", ...command];
};

const changesNothing = (
  packages: readonly string[],
): Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner> =>
  run("apt-get", ["-qq", "-s", "install", ...packages]).pipe(
    Effect.map((planned) =>
      pipe(Str.split(planned, "\n"), Arr.some(startsWithAny(["Inst ", "Conf "]))),
    ),
    Effect.map((changes) => !changes),
    Effect.orElseSucceed(() => false),
  );

const field = (name: string): string => `\${${name}}`;

/** @hime5 vpa-dependencies.linux-packages.status-format */
const STATUS_FORMAT = `${field("Package")} ${field("db:Status-Status")}\n`;

const statusesOf = (
  packages: readonly string[],
): Effect.Effect<
  Option.Option<readonly string[]>,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> =>
  run("dpkg-query", ["-W", `-f=${STATUS_FORMAT}`, ...packages]).pipe(
    Effect.catchIf(
      ({ code }) => code !== COMMAND_NOT_FOUND,
      ({ output }) => Effect.succeed(output),
    ),
    Effect.map(Str.split("\n")),
    Effect.option,
  );

const areInstalled = (
  packages: readonly string[],
): Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* installed() {
    const statuses = yield* statusesOf(packages);
    const missing = pipe(
      Option.toArray(statuses),
      Arr.flatMap((lines) =>
        pipe(
          packages,
          Arr.filter((name) => !Arr.contains(lines, `${name} installed`)),
        ),
      ),
    );
    return Arr.isReadonlyArrayEmpty(missing) || (yield* changesNothing(packages));
  });

const isHeldElsewhere = ({ message }: CommandFailed): boolean => Str.includes(HELD_LOCK)(message);

const aptGet =
  (packages: readonly string[]) =>
  (
    args: readonly string[],
  ): Effect.Effect<void, VpaError, ChildProcessSpawner.ChildProcessSpawner> => {
    const [program = "env", ...rest] = elevated([...UNATTENDED, "apt-get", "-qq", ...args]);
    return run(program, rest).pipe(
      Effect.retry({
        schedule: Schedule.spaced("2 seconds"),
        times: LOCK_RETRIES,
        while: isHeldElsewhere,
      }),
      Effect.mapError(({ message }) =>
        checksFailed(
          `the packages of ${PACKAGES_FILE} are not installed; run "sudo apt-get install ${Arr.join(packages, " ")}" yourself: ${message}`,
        ),
      ),
      Effect.asVoid,
    );
  };

const listed = (root: string): Effect.Effect<readonly string[], InstallError, Services> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = path.join(root, PACKAGES_FILE);
    const applies = yield* onLinuxOutsideCi;
    const present = yield* fs.exists(file);
    if (!applies || !present) {
      return [];
    }
    const text = yield* fs.readFileString(file);
    return packagesOf(text);
  });

/** @internal */
export const installLinuxPackages = (
  root: string,
): Effect.Effect<Option.Option<number>, InstallError, Services> =>
  Effect.gen(function* install() {
    const packages = yield* listed(root);
    const complete = Arr.isReadonlyArrayEmpty(packages) || (yield* areInstalled(packages));
    if (complete) {
      return Option.none();
    }
    yield* aptGet(packages)(["update"]);
    yield* aptGet(packages)(["install", "-y", ...packages]);
    return Option.some(packages.length);
  });
