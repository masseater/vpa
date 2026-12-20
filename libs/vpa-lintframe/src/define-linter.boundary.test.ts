import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import type { Finding, Outcome, ToolError, ToolServices } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Exit,
  FileSystem,
  Order,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { LintSettings } from "#/index.ts";

import { linted, plugin, whole, words } from "./words-linter.test.fixture.ts";
import type { WordRule } from "./words-linter.test.fixture.ts";

/** @hime5 vpa-lintframe.test.define-linter.settings */
type Settings = LintSettings<WordRule, { readonly marker?: string }>;

/** @hime5 vpa-lintframe.test.define-linter.fixture-services */
type FixtureServices = ToolServices | Scope.Scope;

/** @hime5 vpa-lintframe.test.define-linter.files */
const FILES = {
  "a.md": "TODO here\n",
  "b.txt": "TODO here\n",
  "old/c.md": "TODO here\n",
  "docs/d.md": "TODO here\n",
  "docs/e.md": "nothing\n",
};

/** @hime5 vpa-lintframe.test.define-linter.selected */
const SELECTED = ["a.md", "docs/d.md", "docs/e.md"];

/** @hime5 vpa-lintframe.test.define-linter.reported */
const REPORTED = ["a.md", "docs/d.md"];

/** @hime5 vpa-lintframe.test.define-linter.native-plugin */
const NATIVE = new URL("../test-plugin/index.ts", import.meta.url).href;

/** @hime5 vpa-lintframe.test.define-linter.native-timeout */
const NATIVE_TIMEOUT = 600_000;

const repository = (): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-lintframe-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(FILES),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

/** @hime5 vpa-lintframe.test.define-linter.run */
interface Run {
  readonly root: string;
  readonly settings: Settings;
  readonly given?: readonly string[];
}

const checked = ({
  root,
  settings,
  given = [],
}: Run): Effect.Effect<Outcome, ToolError, ToolServices> => {
  linted.length = 0;
  return words.check({ key: "words", root, configFiles: [], settings, arguments: given });
};

const sortedText = (items: readonly string[]): readonly string[] =>
  pipe(items, Arr.dedupe, Arr.sortBy(Str.Order));

const filesOf = (outcome: Outcome): readonly string[] =>
  sortedText(
    pipe(
      outcome.findings,
      Arr.map(({ file }) => file),
    ),
  );

const lintedNow = (): readonly string[] => sortedText(linted);

const idsOf = (active: readonly { readonly id: string }[]): readonly string[] =>
  pipe(
    active,
    Arr.map(({ id }) => id),
  );

/** @hime5 vpa-lintframe.test.define-linter.todo */
const TODO: Settings = {
  plugins: { words: plugin },
  rules: { "words/todo": "error" },
  ignores: ["old/**"],
};

/** @hime5 vpa-lintframe.test.define-linter.folds */
const folds = Effect.gen(function* folds() {
  const root = yield* repository();
  const active = yield* words.resolve({
    root,
    file: "a.md",
    settings: {
      extends: [
        { plugins: { words: plugin }, rules: { "words/todo": ["error", { word: "FIXME" }] } },
      ],
      rules: { "words/todo": "error" },
    },
  });
  deepStrictEqual(
    pipe(
      active,
      Arr.map(({ id, options }) => ({ id, options })),
    ),
    [{ id: "words/todo", options: { word: "FIXME" } }],
  );
});

/** @hime5 vpa-lintframe.test.define-linter.overrides */
const overrides = Effect.gen(function* overrides() {
  const root = yield* repository();
  const settings: Settings = {
    ...TODO,
    overrides: [{ files: ["docs/**"], rules: { "words/todo": "off" } }],
  };
  const docs = yield* words.resolve({ root, file: "docs/d.md", settings });
  const top = yield* words.resolve({ root, file: "a.md", settings });
  deepStrictEqual([idsOf(docs), idsOf(top)], [[], ["words/todo"]]);
});

/** @hime5 vpa-lintframe.test.define-linter.warn */
const warn = Effect.gen(function* warn() {
  const exit = yield* Schema.decodeEffect(words.settings)({
    plugins: { words: plugin },
    rules: { "words/todo": "warn" },
  }).pipe(Effect.exit);
  assertTrue(Exit.isFailure(exit));
});

/** @hime5 vpa-lintframe.test.define-linter.unknown-id */
const unknownId = Effect.gen(function* unknownId() {
  const root = yield* repository();
  const error = yield* checked({
    root,
    settings: { plugins: { words: plugin }, rules: { "words/none": "error" } },
  }).pipe(Effect.flip);
  assertTrue(Str.includes("words/none")(error.message));
});

/** @hime5 vpa-lintframe.test.define-linter.repository-overrides */
const repositoryOverrides = Effect.gen(function* repositoryOverrides() {
  const root = yield* repository();
  const error = yield* whole
    .check({
      key: "whole",
      root,
      configFiles: [],
      settings: { ...TODO, overrides: [{ files: ["docs/**"], rules: { "words/todo": "off" } }] },
      arguments: [],
    })
    .pipe(Effect.flip);
  assertTrue(Str.includes("overrides")(error.message));
});

/** @hime5 vpa-lintframe.test.define-linter.targets */
const targets = Effect.gen(function* targets() {
  const root = yield* repository();
  const all = yield* checked({ root, settings: TODO });
  const allLinted = lintedNow();
  const docs = yield* checked({ root, settings: TODO, given: ["docs"] });
  deepStrictEqual([filesOf(all), allLinted, filesOf(docs)], [REPORTED, SELECTED, ["docs/d.md"]]);
});

/** @hime5 vpa-lintframe.test.define-linter.remembers */
const remembers = Effect.gen(function* remembers() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repository();
  const first = yield* checked({ root, settings: TODO });
  const firstLinted = lintedNow();
  const second = yield* checked({ root, settings: TODO });
  const secondLinted = lintedNow();
  yield* fs.writeFileString(path.join(root, "a.md"), "TODO changed\n").pipe(Effect.orDie);
  yield* checked({ root, settings: TODO });
  deepStrictEqual(
    [firstLinted, secondLinted, lintedNow(), filesOf(second)],
    [SELECTED, [], ["a.md"], filesOf(first)],
  );
});

/** @hime5 vpa-lintframe.test.define-linter.sibling */
const sibling = Effect.gen(function* sibling() {
  const root = yield* repository();
  const settings: Settings = { ...TODO, rules: { "words/sibling": "error" } };
  yield* checked({ root, settings });
  const again = yield* checked({ root, settings });
  deepStrictEqual([lintedNow(), filesOf(again)], [SELECTED, REPORTED]);
});

/** @hime5 vpa-lintframe.test.define-linter.by-file */
const ByFile = Order.mapInput(Str.Order, ({ file }: Finding) => file);

/** @hime5 vpa-lintframe.test.define-linter.native */
const native = Effect.gen(function* native() {
  const root = yield* repository();
  const outcome = yield* checked({
    root,
    settings: {
      plugins: { rs: words.nativePlugin(NATIVE) },
      rules: { "rs/no-todo": "error" },
    },
  });
  deepStrictEqual(
    pipe(
      outcome.findings,
      Arr.sortBy(ByFile),
      Arr.map(({ rule, file }) => ({ rule, file })),
    ),
    [
      { rule: "rs/no-todo", file: "a.md" },
      { rule: "rs/no-todo", file: "docs/d.md" },
      { rule: "rs/no-todo", file: "old/c.md" },
    ],
  );
});

layer(fixtureLayer)("defineLinter", (it) => {
  it.effect(
    "folds extends below the settings and keeps options the upper layer leaves out",
    () => folds,
  );

  it.effect("drops a rule that an override turns off for the files it matches", () => overrides);

  it.effect("refuses warn before the check", () => warn);

  it.effect("refuses a rule id that no plugin has", () => unknownId);

  it.effect(
    "refuses overrides in a linter that checks the whole repository",
    () => repositoryOverrides,
  );

  it.effect(
    "checks the files git lists that the linter selects, minus ignores and outside the arguments",
    () => targets,
  );

  it.effect("remembers the findings of each file until the file changes", () => remembers);

  it.effect("runs a rule that reads other files on every check", () => sibling);

  it.effect("runs a rule written in Rust from the same plugins and rules", () => native, {
    timeout: NATIVE_TIMEOUT,
  });
});
