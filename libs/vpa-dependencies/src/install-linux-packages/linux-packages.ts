import { userInfo } from "node:os";

import { checksFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Path,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-dependencies.linux-packages.file */
const PACKAGES_FILE = ".github/linux-packages.txt";

/** @hime5 vpa-dependencies.linux-packages.root-user */
const ROOT_USER = 0;

/** @hime5 vpa-dependencies.linux-packages.success */
const SUCCESS = 0;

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
  Effect.map((ci) => process.platform === "linux" && Option.isNone(ci)),
  Effect.orElseSucceed(() => false),
);

const elevated = (args: readonly string[]): readonly string[] => {
  if (userInfo().uid === ROOT_USER) {
    return args;
  }
  return ["sudo", "-n", ...args];
};

const missing = (
  packages: readonly string[],
): Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner> =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) =>
      spawner.exitCode(
        ChildProcess.make("dpkg", ["-s", ...packages], { stdout: "ignore", stderr: "ignore" }),
      ),
    ),
    Effect.map((code) => code !== SUCCESS),
    Effect.orElseSucceed(() => false),
  );

const aptGet = (
  args: readonly string[],
): Effect.Effect<void, InstallError, ChildProcessSpawner.ChildProcessSpawner> => {
  const [command = "apt-get", ...rest] = elevated(["apt-get", "-qq", ...args]);
  return ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) =>
      spawner.exitCode(
        ChildProcess.make(command, rest, {
          env: { DEBIAN_FRONTEND: "noninteractive" },
          extendEnv: true,
          stdout: "ignore",
          stderr: "inherit",
        }),
      ),
    ),
    Effect.flatMap((code) => {
      if (code === SUCCESS) {
        return Effect.void;
      }
      return Effect.fail(
        checksFailed(
          `apt-get ${Arr.join(args, " ")} exited with ${code}, so the packages in ${PACKAGES_FILE} are not installed`,
        ),
      );
    }),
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
    const needed = Arr.isReadonlyArrayNonEmpty(packages) && (yield* missing(packages));
    if (!needed) {
      return Option.none();
    }
    yield* aptGet(["update"]);
    yield* aptGet(["install", "-y", ...packages]);
    return Option.some(packages.length);
  });
