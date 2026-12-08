import { betterleaks } from "@r_masseater/h56m/presets";
import { toJson } from "@r_masseater/node-repo/text";
import {
  Effect,
  Function as Fn,
  Layer,
  Predicate,
  Ref,
  Sink,
  Stdio,
  Stream,
  Array as Arr,
  String as Str,
  pipe,
} from "effect";
import type { Exit, Scope } from "effect";

import type { CommandError, CommandServices } from "#/command.ts";
import { commitEmpty, directoryWith, lines, runGit } from "#/fixture.test.support.ts";

import { runVpa } from "./vpa.ts";

/**
 * Exit and standard output of one vpa run in a test.
 * @internal
 */
export interface Captured {
  readonly exit: Exit.Exit<void, CommandError>;
  readonly output: string;
}

/**
 * Fixture config that turns on commitlint, dependency bans, secret scanning and textlint for the
 * test repository.
 * @hime5 vite-plus-adopt.test.vpa.config
 */
const CONFIG = lines(
  "export default {",
  '  commitlint: { rules: { "type-empty": [2, "never"] } },',
  '  dependencyRules: { banned: { "use the stack": ["left-pad"] } },',
  `  h56m: { extend: { path: "${betterleaks}" }, ignoredSecrets: ["0".repeat(64)] },`,
  '  textlint: { ignores: ["skip/**"], rules: {} },',
  "};",
);

/**
 * Minimal package manifest source with the given dependencies for fixture repositories.
 * @internal
 */
export const manifest = (dependencies: Readonly<Record<string, string>>): string =>
  toJson({ name: "fixture", dependencies });

/**
 * Files every fixture repository starts with: the config, a workspace with one package, and docs
 * one of which is ignored.
 * @hime5 vite-plus-adopt.test.vpa.repository
 */
const REPOSITORY = {
  "vite.config.ts": CONFIG,
  "package.json": manifest({}),
  "pnpm-workspace.yaml": lines("packages:", "  - libs/*"),
  "libs/a/package.json": manifest({ effect: "4.1.2" }),
  "docs/guide.md": "# Guide\n",
  "skip/notes.md": "#Notes\n",
};

/**
 * Git command that points origin/main at the base commit, so checks see a range from the base.
 * @hime5 vite-plus-adopt.test.vpa.origin-main
 */
const ORIGIN_MAIN: readonly (readonly string[])[] = [
  ["update-ref", "refs/remotes/origin/main", "HEAD"],
];

/**
 * Extra files, commits after the base, base message and remote refs a fixture repository is built
 * with.
 * @internal
 */
export interface History {
  readonly files?: Readonly<Record<string, string>>;
  readonly commits?: readonly string[];
  readonly base?: string;
  readonly remoteRefs?: readonly (readonly string[])[];
}

/**
 * Builds a git repository with the fixture files, a base commit, remote refs and later commits.
 * @internal
 */
export const repositoryWith = ({
  files = {},
  commits = [],
  base = "feat: base",
  remoteRefs = ORIGIN_MAIN,
}: History = {}): Effect.Effect<string, never, CommandServices | Scope.Scope> =>
  Effect.gen(function* repository() {
    const root = yield* directoryWith({ ...REPOSITORY, ...files });
    yield* commitEmpty(root, base);
    yield* Effect.forEach(remoteRefs, (args) => runGit(root, args), { concurrency: 1 });
    yield* Effect.forEach(commits, (message) => commitEmpty(root, message), { concurrency: 1 });
    return root;
  });

/**
 * Argument count at which the dual runner is called with the repository root first.
 * @hime5 vite-plus-adopt.test.vpa.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Runs vpa with the given standard input and captures its exit and standard output.
 * @internal
 */
export const runPiped =
  (stdin: string) =>
  (root: string, args: readonly string[]): Effect.Effect<Captured, never, CommandServices> =>
    Effect.gen(function* capture() {
      const written = yield* Ref.make<readonly (string | Uint8Array)[]>([]);
      const stdout = Sink.collect<string | Uint8Array>().pipe(
        Sink.mapEffect((chunks) => Ref.set(written, chunks)),
      );
      const stdio = Stdio.layerTest({
        stdout: () => stdout,
        stdin: Stream.make(new TextEncoder().encode(stdin)),
      });
      const context = yield* Layer.build(stdio);
      const exit = yield* Effect.exit(runVpa(root, args).pipe(Effect.provideContext(context)));
      const chunks = yield* Ref.get(written);
      return { exit, output: pipe(chunks, Arr.filter(Predicate.isString), Arr.join("")) };
    }).pipe(Effect.scoped);

/**
 * Runs vpa with empty standard input, callable data-first or data-last.
 * @internal
 */
export const run: {
  (args: readonly string[]): (root: string) => Effect.Effect<Captured, never, CommandServices>;
  (root: string, args: readonly string[]): Effect.Effect<Captured, never, CommandServices>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (root: string, args: readonly string[]): Effect.Effect<Captured, never, CommandServices> =>
    runPiped("")(root, args),
);

/**
 * Lines of vpa output that report a passed or failed check.
 * @internal
 */
export const statusLines = (output: string): readonly string[] =>
  pipe(
    Str.split(output, "\n"),
    Arr.filter((line) => Str.startsWith("✓ ")(line) || Str.startsWith("✗ ")(line)),
  );

/**
 * Lines of vpa output that report a failed check.
 * @internal
 */
export const failedChecksOf = (output: string): readonly string[] =>
  pipe(statusLines(output), Arr.filter(Str.startsWith("✗ ")));
