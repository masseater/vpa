import { once } from "@r_masseater/node-repo/local-state";
import { run } from "@r_masseater/node-repo/process";
import type { installAll } from "@r_masseater/vpa";
import { Effect, Option } from "effect";
import type { FileSystem, Path } from "effect";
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

const compiled = ({
  directory,
  output,
}: PackageBuild): Effect.Effect<string, ToolError, ChildProcessSpawner.ChildProcessSpawner> =>
  run("blood", ["build", "--emit", "cdylib", "--release", "-o", output], { cwd: directory }).pipe(
    Effect.as(output),
  );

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
