import { run } from "@r_masseater/node-repo/process";
import type { installAll } from "@r_masseater/vpa";
import { Boolean as Bool, Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.blood.manifest */
export const BLOOD_MANIFEST = "package.blood";

/** @hime5 vpa-lintframe.blood.package-build */
export interface PackageBuild {
  readonly directory: string;
  readonly output: string;
  readonly release: boolean;
}

/** @internal */
export const buildPackage = ({
  directory,
  output,
  release,
}: PackageBuild): Effect.Effect<string, ToolError, ChildProcessSpawner.ChildProcessSpawner> =>
  run(
    "blood",
    [
      "build",
      "--emit",
      "cdylib",
      Bool.match(release, { onFalse: () => "--dev", onTrue: () => "--release" }),
      "-o",
      output,
    ],
    { cwd: directory },
  ).pipe(Effect.as(output));
