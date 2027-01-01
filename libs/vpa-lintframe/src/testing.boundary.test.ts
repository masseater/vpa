import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Path, Schema, String as Str, pipe } from "effect";

import { defineLinter } from "./index.ts";
import { lintFiles, testRepository } from "./testing.ts";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

/** @hime5 vpa-lintframe.test.testing.own-schema */
const OwnSchema = Schema.Struct({});

type Lint = Parameters<typeof defineLinter<RuleMeta, typeof OwnSchema.fields>>[0]["lint"];

const lint: Lint = ({ root, groups }) =>
  Effect.gen(function* readAll() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = pipe(
      groups,
      Arr.flatMap((group) => group.files),
    );
    const found = yield* Effect.forEach(
      files,
      (file) =>
        fs
          .readFileString(path.join(root, file))
          .pipe(Effect.map((text) => ({ file, isLeft: Str.includes("TODO")(text) }))),
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    const findings = pipe(
      found,
      Arr.filter(({ isLeft }) => isLeft),
      Arr.map(({ file }) => ({ rule: "words/todo", file, message: "TODO is left" })),
    );
    return { findings };
  });

/** @hime5 vpa-lintframe.test.testing.linter */
const linter = defineLinter<RuleMeta, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "file",
  settings: OwnSchema,
  lint,
});

/** @hime5 vpa-lintframe.test.testing.words */
const words = defineTool({
  key: "words",
  manifest: { name: "@vpa-test/words", version: "0.0.0" },
  module: import.meta.url,
  settings: linter.settings,
  takes: "pathspecs",
  fixes: false,
  check: linter.check,
});

/** @hime5 vpa-lintframe.test.testing.settings */
const settings = {
  plugins: { words: { rules: { todo: { meta: { description: "Leaves no TODO" } } } } },
  rules: { "words/todo": "error" },
} as const;

/** @hime5 vpa-lintframe.test.testing.files */
const FILES = {
  "a.md": "TODO\n",
  "docs/b.md": new TextEncoder().encode("TODO\n"),
  "c.txt": "TODO\n",
};

const filesOf = (findings: readonly { readonly file: string }[]): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ file }) => file),
    Arr.sortWith((file) => file, Str.Order),
  );

layer(fixtureLayer)("the test helpers of a linter", (it) => {
  it.effect("lints the given files with the given settings", () =>
    Effect.gen(function* lintsFiles() {
      const all = yield* lintFiles(words, { files: FILES, settings });
      const docs = yield* lintFiles(words, { files: FILES, settings, selected: ["docs"] });
      deepStrictEqual([filesOf(all), filesOf(docs)], [["a.md", "docs/b.md"], ["docs/b.md"]]);
    }),
  );

  it.effect("lints a repository again after a change", () =>
    Effect.gen(function* lintsAgain() {
      const repository = yield* testRepository(words, FILES);
      yield* repository.write({ "a.md": "done\n" });
      const found = yield* repository.lint(settings);
      deepStrictEqual(filesOf(found), ["docs/b.md"]);
    }),
  );

  it.effect("fails with settings that do not fit", () =>
    Effect.gen(function* refuses() {
      const failure = yield* lintFiles(words, {
        files: FILES,
        settings: { rules: { "words/none": "error" } },
      }).pipe(Effect.flip);
      deepStrictEqual(Str.includes("words/none")(failure.message), true);
    }),
  );
});
