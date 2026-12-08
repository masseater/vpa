import { Array as Arr, Effect, Stdio, Stream, String as Str, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandError, CommandServices } from "#/command.ts";
import { checksFailed } from "#/errors.ts";

/**
 * All-zero sha git sends for a ref that the push deletes.
 * @hime5 vite-plus-adopt.pushed-refs.deleted
 */
const DELETED = /^0+$/u;

/**
 * Prefix of tag refs, which the pushed tree check ignores.
 * @hime5 vite-plus-adopt.pushed-refs.tag-prefix
 */
const TAG = "refs/tags/";

/** One line of the pre-push hook input: the local ref, its commit and the remote ref it updates. */
interface PushedRef {
  readonly localRef: string;
  readonly localSha: string;
  readonly remoteRef: string;
}

/** Parses one pre-push input line into a pushed ref, or nothing for a blank line. */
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

/** Tells whether a pushed ref updates a branch, rather than deleting a ref or pushing a tag. */
const isPushedBranch = ({ localSha, remoteRef }: PushedRef): boolean =>
  localSha !== "" && !DELETED.test(localSha) && !Str.startsWith(TAG)(remoteRef);

/** Reads the branches being pushed from the pre-push hook input. */
const pushedBranchesOf = (stdin: string): readonly PushedRef[] =>
  pipe(Str.split(stdin, "\n"), Arr.flatMap(pushedRefOf), Arr.filter(isPushedBranch));

/** Lists the pushed branches that point at a commit other than the checked-out one. */
const refsOtherThan = (head: string, branches: readonly PushedRef[]): readonly string[] =>
  pipe(
    branches,
    Arr.filter((ref) => ref.localSha !== head),
    Arr.map(({ localRef, remoteRef }) => `${localRef} -> ${remoteRef}`),
  );

/** Explains why pushing refs whose tree was not checked is refused and how to push them. */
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

/**
 * Fails a push when a pushed branch is not the checked-out commit, since pre-push only checks the
 * working tree.
 * @internal
 */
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
