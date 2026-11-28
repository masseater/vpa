import { Array as Arr, Effect, Stdio, Stream, String as Str, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandEffect } from "#/shared/lib/command.ts";
import { checksFailed } from "#/shared/lib/errors.ts";

const DELETED = /^0+$/u;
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

const refsOtherThan = (head: string, stdin: string): readonly string[] =>
  pipe(
    Str.split(stdin, "\n"),
    Arr.flatMap(pushedRefOf),
    Arr.filter((ref) => isPushedBranch(ref) && ref.localSha !== head),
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
export const checkPushedRefs = (root: string): CommandEffect =>
  Effect.gen(function* pushedRefs() {
    const stdio = yield* Stdio.Stdio;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const stdin = yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString);
    const head = yield* spawner.string(
      ChildProcess.make("git", ["rev-parse", "HEAD"], { cwd: root }),
    );
    const others = refsOtherThan(Str.trim(head), stdin);
    if (Arr.isReadonlyArrayNonEmpty(others)) {
      return yield* checksFailed(messageFor(others));
    }
    return yield* Effect.void;
  });
