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

/** @internal */
export interface Captured {
  readonly exit: Exit.Exit<void, CommandError>;
  readonly output: string;
}

/** @hime5 vite-plus-adopt.test.vpa.config Fixture config that turns on commitlint, dependency bans, secret scanning and textlint for the test repository. */
const CONFIG = lines(
  "export default {",
  '  commitlint: { rules: { "type-empty": [2, "never"] } },',
  '  dependencyRules: { banned: { "use the stack": ["left-pad"] } },',
  `  h56m: { extend: { path: "${betterleaks}" }, ignoredSecrets: ["0".repeat(64)] },`,
  '  textlint: { ignores: ["skip/**"], rules: {} },',
  "};",
);

/** @internal */
export const manifest = (dependencies: Readonly<Record<string, string>>): string =>
  toJson({ name: "fixture", dependencies });

/** @hime5 vite-plus-adopt.test.vpa.repository Files every fixture repository starts with: the config, a workspace with one package, and docs one of which is ignored. */
const REPOSITORY = {
  "vite.config.ts": CONFIG,
  "package.json": manifest({}),
  "pnpm-workspace.yaml": lines("packages:", "  - libs/*"),
  "libs/a/package.json": manifest({ effect: "4.1.2" }),
  "docs/guide.md": "# Guide\n",
  "skip/notes.md": "#Notes\n",
};

/** @hime5 vite-plus-adopt.test.vpa.origin-main Git command that points origin/main at the base commit, so checks see a range from the base. */
const ORIGIN_MAIN: readonly (readonly string[])[] = [
  ["update-ref", "refs/remotes/origin/main", "HEAD"],
];

/** @internal */
export interface History {
  readonly files?: Readonly<Record<string, string>>;
  readonly commits?: readonly string[];
  readonly base?: string;
  readonly remoteRefs?: readonly (readonly string[])[];
}

/** @internal */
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

/** @hime5 vite-plus-adopt.test.vpa.data-first-arity Argument count at which the dual runner is called with the repository root first. */
const DATA_FIRST_ARITY = 2;

/** @internal */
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

/** @internal */
export const run: {
  (args: readonly string[]): (root: string) => Effect.Effect<Captured, never, CommandServices>;
  (root: string, args: readonly string[]): Effect.Effect<Captured, never, CommandServices>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (root: string, args: readonly string[]): Effect.Effect<Captured, never, CommandServices> =>
    runPiped("")(root, args),
);

/** @internal */
export const statusLines = (output: string): readonly string[] =>
  pipe(
    Str.split(output, "\n"),
    Arr.filter((line) => Str.startsWith("✓ ")(line) || Str.startsWith("✗ ")(line)),
  );

/** @internal */
export const failedChecksOf = (output: string): readonly string[] =>
  pipe(statusLines(output), Arr.filter(Str.startsWith("✗ ")));
