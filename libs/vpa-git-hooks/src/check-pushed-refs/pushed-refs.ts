import { run } from "@r_masseater/node-repo/process";
import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Stdio, Stream, String as Str, pipe } from "effect";

import type { CommandError, CommandServices } from "#/command.ts";

/** @hime5 vpa-git-hooks.pushed-refs.object-name */
const OBJECT_NAME = /^[0-9a-f]+$/u;

/** @hime5 vpa-git-hooks.pushed-refs.no-commit */
const NO_COMMIT = /^0+$/u;

/** @hime5 vpa-git-hooks.pushed-refs.branches */
const BRANCHES = "refs/heads/";

/** @hime5 vpa-git-hooks.pushed-refs.unless-on-the-remote */
const UNLESS_ON_THE_REMOTE = ["--not", "--remotes=origin"];

/** @hime5 vpa-git-hooks.pushed-refs.concurrency */
const CONCURRENCY = 8;

/** @hime5 vpa-git-hooks.pushed-refs.separator */
const SEPARATOR = " ";

/** @hime5 vpa-git-hooks.pushed-refs.fields-after-the-local-ref */
const FIELDS_AFTER_LOCAL_REF = 3;

/** @hime5 vpa-git-hooks.pushed-refs.pushed-ref */
export interface PushedRef {
  readonly localRef: string;
  readonly localOid: string;
  readonly remoteRef: string;
}

const pushedRefOf = (line: string): Option.Option<PushedRef> => {
  const fields = Str.split(line, SEPARATOR);
  const [localOid = "", remoteRef = "", remoteOid = ""] = Arr.takeRight(
    fields,
    FIELDS_AFTER_LOCAL_REF,
  );
  const localRef = Arr.join(Arr.dropRight(fields, FIELDS_AFTER_LOCAL_REF), SEPARATOR);
  const written =
    Str.isNonEmpty(localRef) && OBJECT_NAME.test(localOid) && OBJECT_NAME.test(remoteOid);
  return Option.liftPredicate({ localRef, localOid, remoteRef }, () => written);
};

/** @internal */
export const pushedRefsIn = (stdin: string): Option.Option<readonly PushedRef[]> =>
  pipe(Str.split(stdin, "\n"), Arr.filter(Str.isNonEmpty), Arr.map(pushedRefOf), (refs) =>
    Option.all(refs),
  );

const isBranch = ({ remoteRef }: PushedRef): boolean => Str.startsWith(BRANCHES)(remoteRef);

const bringsUncheckedCommit =
  (root: string, head: string) =>
  (ref: PushedRef): Effect.Effect<boolean, never, CommandServices> => {
    if (ref.localOid === head) {
      return Effect.succeed(false);
    }
    if (isBranch(ref)) {
      return Effect.succeed(true);
    }
    const commit = `${ref.localOid}^{commit}`;
    return run("git", ["rev-list", "--max-count=1", commit, ...UNLESS_ON_THE_REMOTE], {
      cwd: root,
    }).pipe(
      Effect.map((brought) => Str.isNonEmpty(brought) && brought !== head),
      Effect.orElseSucceed(() => true),
    );
  };

const messageFor = (refs: readonly PushedRef[]): string =>
  pipe(
    [
      "pre-push checks only the tree that is checked out, and these refs point at other commits:",
      ...pipe(
        refs,
        Arr.map(({ localRef, remoteRef }) => `  ${localRef} -> ${remoteRef}`),
      ),
      "Check out each branch or tag and push it on its own, so its own tree is checked.",
    ],
    Arr.join("\n"),
  );

const refsFromGit: Effect.Effect<readonly PushedRef[], CommandError, CommandServices> = Effect.gen(
  function* read() {
    const stdio = yield* Stdio.Stdio;
    const stdin = yield* stdio.stdin.pipe(Stream.decodeText(), Stream.mkString);
    return yield* Effect.fromOption(pushedRefsIn(stdin)).pipe(
      Effect.mapError(() =>
        checksFailed(`pre-push reads the refs that Git writes, and got something else:\n${stdin}`),
      ),
    );
  },
);

/** @internal */
export const checkPushedRefs = (
  root: string,
): Effect.Effect<readonly string[], CommandError, CommandServices> =>
  Effect.gen(function* pushedRefs() {
    const refs = yield* refsFromGit;
    const updates = pipe(
      refs,
      Arr.filter(({ localOid }) => !NO_COMMIT.test(localOid)),
    );
    if (Arr.isReadonlyArrayEmpty(updates)) {
      return [];
    }
    const head = yield* run("git", ["rev-parse", "HEAD"], { cwd: root });
    const others = yield* Effect.filter(updates, bringsUncheckedCommit(root, head), {
      concurrency: CONCURRENCY,
    });
    if (Arr.isReadonlyArrayNonEmpty(others)) {
      return yield* checksFailed(messageFor(others));
    }
    return pipe(
      updates,
      Arr.filter(isBranch),
      Arr.map(({ remoteRef }) => Str.slice(BRANCHES.length)(remoteRef)),
    );
  });
