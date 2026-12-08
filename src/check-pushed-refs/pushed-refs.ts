import { Array as Arr, Effect, Stdio, Stream, String as Str, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandError, CommandServices } from "#/command.ts";
import { checksFailed } from "#/errors.ts";

/** @hime5 vite-plus-adopt.pushed-refs.deleted All-zero sha git sends for a ref that the push deletes. */
const DELETED = /^0+$/u;

/** @hime5 vite-plus-adopt.pushed-refs.tag-prefix Prefix of tag refs, which the pushed tree check ignores. */
const TAG = "refs/tags/";

interface PushedRef {
  readonly localRef: string;
  readonly localSha: string;
  readonly remoteRef: string;
}

const pushedRefOf = (line: string): readonly PushedRef[] =>
  pipe(
    Str.split(Str.trim(line), /\s+/u),
    Arr.match({
      onEmpty: (): readonly PushedRef[] => [],
      onNonEmpty: ([localRef, localSha = "", remoteRef = ""]) => [
        { localRef, localSha, remoteRef },
      ],
    }),
  );

const isPushedBranch = ({ localSha, remoteRef }: PushedRef): boolean =>
  localSha !== "" && !DELETED.test(localSha) && !Str.startsWith(TAG)(remoteRef);

const pushedBranchesOf = (stdin: string): readonly PushedRef[] =>
  pipe(Str.split(stdin, "\n"), Arr.flatMap(pushedRefOf), Arr.filter(isPushedBranch));

const refsOtherThan = (head: string, branches: readonly PushedRef[]): readonly string[] =>
  pipe(
    branches,
    Arr.filter((ref) => ref.localSha !== head),
    Arr.map(({ localRef, remoteRef }) => `${localRef} -> ${remoteRef}`),
  );

const messageFor = (refs: readonly string[]): string =>
  pipe(
    [
      "pre-push checks only the tree that is checked out, and these refs point at other commits:",
      ...pipe(
        refs,
        Arr.map((ref) => `  ${ref}`),
      ),
      "Check out each branch and push it on its own, so its own tree is checked.",
    ],
    Arr.join("\n"),
  );

/** @internal */
export const checkPushedRefs = (
  root: string,
): Effect.Effect<boolean, CommandError, CommandServices> =>
  Effect.gen(function* pushedRefs() {
    const stdio = yield* Stdio.Stdio;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const stdin = yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString);
    const head = yield* spawner.string(
      ChildProcess.make("git", ["rev-parse", "HEAD"], { cwd: root }),
    );
    const branches = pushedBranchesOf(stdin);
    const others = refsOtherThan(Str.trim(head), branches);
    if (Arr.isReadonlyArrayNonEmpty(others)) {
      return yield* checksFailed(messageFor(others));
    }
    return Arr.isReadonlyArrayNonEmpty(branches);
  });
