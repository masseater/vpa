import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Effect, FileSystem, Path, Record as Rec } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { generatedNames, scriptsOf, withoutBlock, writeGitHooks } from "./git-hooks.ts";

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, Services | Scope.Scope> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-git-hooks-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

/** @hime5 vpa-git-hooks.test.git-hooks.services */
type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path;

/** @hime5 vpa-git-hooks.test.git-hooks.none */
const NONE = 0;

/** @hime5 vpa-git-hooks.test.git-hooks.two */
const TWO = 2;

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

const repository = (): Effect.Effect<string, never, Services | Scope.Scope> =>
  directoryWith({ ".vite-hooks/.keep": "" });

/** @hime5 vpa-git-hooks.test.git-hooks.writes-from-config */
const writesFromConfig = Effect.gen(function* writes() {
  const root = yield* repository();
  const commands = { "post-merge": ["vp install"], "pre-push": ["a", "b"] };
  const first = yield* writeGitHooks(root, commands).pipe(Effect.orDie);
  const second = yield* writeGitHooks(root, commands).pipe(Effect.orDie);
  const merge = yield* readFile(root, ".vite-hooks/post-merge");
  const push = yield* readFile(root, ".vite-hooks/pre-push");
  const exclude = yield* readFile(root, ".git/info/exclude");
  deepStrictEqual([first, second], [TWO, NONE]);
  deepStrictEqual([merge, push], ["vp install\n", "a\nb\n"]);
  deepStrictEqual(generatedNames(exclude), ["post-merge", "pre-push"]);
});

/** @hime5 vpa-git-hooks.test.git-hooks.removes-dropped-hooks */
const removesDroppedHooks = Effect.gen(function* removes() {
  const root = yield* repository();
  yield* writeGitHooks(root, { "post-merge": ["vp install"] }).pipe(Effect.orDie);
  yield* writeGitHooks(root, {}).pipe(Effect.orDie);
  const kept = yield* exists(root, ".vite-hooks/post-merge");
  assertFalse(kept);
});

/** @hime5 vpa-git-hooks.test.git-hooks.skips-without-hooks */
const skipsWithoutHooks = Effect.gen(function* skips() {
  const root = yield* directoryWith({});
  const written = yield* writeGitHooks(root, { "pre-commit": ["vp staged"] }).pipe(Effect.orDie);
  strictEqual(written, NONE);
});

layer(fixtureLayer)("writing git hooks", (it) => {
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
        "a\n# vpa-git-hooks git hooks: begin\n/.vite-hooks/x\n# vpa-git-hooks git hooks: end\nb";
      strictEqual(withoutBlock(exclude), "a\nb");
    }),
  );
});
