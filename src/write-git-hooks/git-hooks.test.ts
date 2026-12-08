import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Effect, FileSystem, Path } from "effect";
import type { Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { directoryWith } from "#/fixture.test.support.ts";

import { generatedNames, scriptsOf, withoutBlock, writeGitHooks } from "./git-hooks.ts";

type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path;

/** @hime5 vite-plus-adopt.test.git-hooks.none Count of hooks written when nothing changed. */
const NONE = 0;

/** @hime5 vite-plus-adopt.test.git-hooks.two Count of hooks written on the first run of the two-hook configuration. */
const TWO = 2;

const configWith = (hooks: string): string => `export default { gitHooks: ${hooks} };\n`;

const readFile = (root: string, file: string): Effect.Effect<string, never, Services> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.readFileString(path.join(root, file)).pipe(Effect.orDie);
  });

const exists = (root: string, file: string): Effect.Effect<boolean, never, Services> =>
  Effect.gen(function* present() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.exists(path.join(root, file)).pipe(Effect.orDie);
  });

const repositoryWith = (
  hooks: string,
  extra: Readonly<Record<string, string>> = {},
): Effect.Effect<string, never, Services | Scope.Scope> =>
  directoryWith({
    "vite.config.mjs": configWith(hooks),
    ".vite-hooks/.keep": "",
    ...extra,
  });

/** @hime5 vite-plus-adopt.test.git-hooks.writes-from-config Checks that each configured hook is written once, a second run writes nothing, and the hooks are excluded from git. */
const writesFromConfig = Effect.gen(function* writes() {
  const root = yield* repositoryWith(`{ "post-merge": ["vp install"], "pre-push": ["a", "b"] }`);
  const first = yield* writeGitHooks(root).pipe(Effect.orDie);
  const second = yield* writeGitHooks(root).pipe(Effect.orDie);
  const merge = yield* readFile(root, ".vite-hooks/post-merge");
  const push = yield* readFile(root, ".vite-hooks/pre-push");
  const exclude = yield* readFile(root, ".git/info/exclude");
  deepStrictEqual([first, second], [TWO, NONE]);
  deepStrictEqual([merge, push], ["vp install\n", "a\nb\n"]);
  deepStrictEqual(generatedNames(exclude), ["post-merge", "pre-push"]);
});

/** @hime5 vite-plus-adopt.test.git-hooks.removes-dropped-hooks Checks that a hook file is deleted once the config stops listing it. */
const removesDroppedHooks = Effect.gen(function* removes() {
  const root = yield* repositoryWith(`{ "post-merge": ["vp install"] }`);
  yield* writeGitHooks(root).pipe(Effect.orDie);
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs
    .writeFileString(path.join(root, "vite.config.mjs"), configWith("{}"))
    .pipe(Effect.orDie);
  yield* writeGitHooks(root).pipe(Effect.orDie);
  const kept = yield* exists(root, ".vite-hooks/post-merge");
  assertFalse(kept);
});

/** @hime5 vite-plus-adopt.test.git-hooks.skips-without-hooks Checks that nothing is written when the repository has no .vite-hooks directory. */
const skipsWithoutHooks = Effect.gen(function* skips() {
  const root = yield* directoryWith({ "vite.config.mjs": configWith("{}") });
  const written = yield* writeGitHooks(root).pipe(Effect.orDie);
  strictEqual(written, NONE);
});

layer(fixtureLayer)("writing git hooks from vite.config", (it) => {
  it.effect("writes each hook of gitHooks and excludes it from git", () =>
    Effect.scoped(writesFromConfig),
  );

  it.effect("removes a hook that gitHooks no longer lists", () =>
    Effect.scoped(removesDroppedHooks),
  );

  it.effect("writes nothing when the repository has no .vite-hooks", () =>
    Effect.scoped(skipsWithoutHooks),
  );

  it.effect("runs git lfs first when the repository uses LFS", () =>
    Effect.sync(() => {
      const scripts = scriptsOf({ "post-merge": ["vp install"] }, true);
      deepStrictEqual(scripts, [
        { name: "post-merge", text: 'git lfs post-merge "$@"\nvp install\n' },
        { name: "post-checkout", text: 'git lfs post-checkout "$@"\n' },
        { name: "post-commit", text: 'git lfs post-commit "$@"\n' },
        { name: "pre-push", text: 'git lfs pre-push "$@"\n' },
      ]);
    }),
  );

  it.effect("keeps the lines outside its own block of the exclude file", () =>
    Effect.sync(() => {
      const exclude =
        "a\n# vite-plus-adopt git hooks: begin\n/.vite-hooks/x\n# vite-plus-adopt git hooks: end\nb";
      strictEqual(withoutBlock(exclude), "a\nb");
    }),
  );
});
