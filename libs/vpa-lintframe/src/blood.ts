import { once } from "@r_masseater/node-repo/local-state";
import { run } from "@r_masseater/node-repo/process";
import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Match, Option, Path } from "effect";
import type { ChildProcessSpawner } from "effect/process";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.blood.manifest */
export const BLOOD_MANIFEST = "package.blood";

/** @hime5 vpa-lintframe.blood.package-build */
export interface PackageBuild {
  readonly directory: string;
  readonly output: string;
}

/** @hime5 vpa-lintframe.blood.build-claim */
const BUILD_CLAIM = { owner: "vpa-lintframe", name: "blood build" };

/** @hime5 vpa-lintframe.blood.build-wait */
const BUILD_WAIT = "200 millis";

/** @hime5 vpa-lintframe.blood.workspace-manifest */
const WORKSPACE_MANIFEST = "workspace.blood";

/** @hime5 vpa-lintframe.blood.lock */
const LOCK = "package.lock";

/** @hime5 vpa-lintframe.blood.command */
const COMMAND: Arr.NonEmptyReadonlyArray<string> = Match.value(process.platform).pipe(
  Match.when("win32", () => ["cmd.exe", "/d", "/c", "blood"] as const),
  Match.orElse(() => ["blood"] as const),
);

const blood =
  (directory: string) =>
  (
    args: readonly string[],
  ): Effect.Effect<string, ToolError, ChildProcessSpawner.ChildProcessSpawner> =>
    run(Arr.headNonEmpty(COMMAND), [...Arr.tailNonEmpty(COMMAND), ...args], { cwd: directory });

const isLocked = (
  directory: string,
): Effect.Effect<boolean, ToolError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* locked() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const holds = (name: string): Effect.Effect<boolean, ToolError> =>
      fs.exists(path.join(directory, name)).pipe(Effect.mapError(toolFailed(directory)));
    if (yield* holds(LOCK)) {
      return true;
    }
    const parent = path.dirname(directory);
    if (parent === directory || (yield* holds(WORKSPACE_MANIFEST))) {
      return false;
    }
    return yield* isLocked(parent);
  });

const compiled = ({
  directory,
  output,
}: PackageBuild): Effect.Effect<
  string,
  ToolError,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function* compile() {
    if (yield* isLocked(directory)) {
      yield* blood(directory)(["pkg", "fetch"]);
    }
    yield* blood(directory)(["build", "--emit", "cdylib", "--release", "-o", output]);
    return output;
  });

const waited = (claimed: Option.Option<string>): Effect.Effect<void> =>
  Option.match(claimed, { onNone: () => Effect.sleep(BUILD_WAIT), onSome: () => Effect.void });

/** @internal */
export const buildPackage = (
  build: PackageBuild,
): Effect.Effect<
  string,
  ToolError,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> =>
  once(BUILD_CLAIM, compiled(build)).pipe(
    Effect.tap(waited),
    Effect.repeat({ until: Option.isSome }),
    Effect.as(build.output),
  );
