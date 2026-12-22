import { selects } from "@r_masseater/quinvaro/glob";
import { listGitFiles, toolFailed } from "@r_masseater/vpa";
import type { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Predicate, pipe } from "effect";
import type { ChildProcessSpawner } from "effect/process";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-lintframe.targets.target-request */
export interface TargetRequest {
  readonly root: string;
  readonly files: readonly string[];
  readonly ignores: readonly string[];
  readonly given: readonly string[];
}

/** @internal */
export const targetFiles = ({
  root,
  files,
  ignores,
  given,
}: TargetRequest): Effect.Effect<
  readonly string[],
  VpaError,
  ChildProcessSpawner.ChildProcessSpawner
> => {
  const ignored = Predicate.not(selects(ignores));
  return listGitFiles(root, given).pipe(
    Effect.mapBoth({
      onFailure: toolFailed("git"),
      onSuccess: (listed) => pipe(listed, Arr.filter(selects(files)), Arr.filter(ignored)),
    }),
  );
};
