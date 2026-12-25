import { pathToFileURL } from "node:url";

import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Exit,
  FileSystem,
  Option,
  Order,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import {
  addonFileOf,
  checkNative,
  encodeInput,
  isNativeRule,
  loadNativePlugin,
  platformTarget,
} from "./addon/index.ts";
import { defineLinter } from "./index.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0]["rule"];

/**
 * @hime5 vpa-lintframe.test.words.word-rule
 */
interface WordRule extends RuleMeta {
  readonly word: string;
}

/** @hime5 vpa-lintframe.test.words.own */
const OwnSchema = Schema.Struct({ marker: Schema.optionalKey(Schema.String) });

type Linter = ReturnType<typeof defineLinter<WordRule, typeof OwnSchema.fields>>;

type LintCall = Parameters<
  Parameters<typeof defineLinter<WordRule, typeof OwnSchema.fields>>[0]["lint"]
>[0];

type LintGroup = LintCall["groups"][number];

type Active = LintGroup["rules"][number];

type ActiveRule<Rule> = Omit<Active, "rule"> & Readonly<{ rule: Rule }>;

/**
 * @hime5 vpa-lintframe.test.words.linted
 */
const linted: string[] = [];

/** @hime5 vpa-lintframe.test.words.text-file */
interface TextFile {
  readonly path: string;
  readonly text: string;
}

const wordOf = ({ rule, options }: ActiveRule<WordRule>): string => {
  const given = options["word"];
  if (Predicate.isString(given)) {
    return given;
  }
  return rule.word;
};

const wordFindings =
  (files: readonly TextFile[]) =>
  (active: ActiveRule<WordRule>): readonly Finding[] =>
    pipe(
      files,
      Arr.filter(({ text }) => Str.includes(wordOf(active))(text)),
      Arr.map(({ path }) => ({
        rule: active.id,
        file: path,
        message: `${wordOf(active)} is left`,
      })),
    );

const nativeFindings =
  (call: LintCall, files: readonly TextFile[]) =>
  (active: ActiveRule<NativeRule>): Effect.Effect<readonly Finding[], ToolError> =>
    encodeInput({ root: call.root, files, read: call.settings }).pipe(
      Effect.flatMap((input) => checkNative(input)(active)),
    );

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isWord = (active: Active): active is ActiveRule<WordRule> => !isNativeRule(active.rule);

const lintGroup =
  (call: LintCall) =>
  (group: LintGroup): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Effect.gen(function* lintFiles() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      linted.push(...group.files);
      const files = yield* Effect.forEach(
        group.files,
        (file) =>
          fs
            .readFileString(path.join(call.root, file))
            .pipe(Effect.map((text): TextFile => ({ path: file, text }))),
        { concurrency: "unbounded" },
      ).pipe(Effect.orDie);
      const native = yield* Effect.forEach(
        pipe(group.rules, Arr.filter(isNative)),
        nativeFindings(call, files),
        { concurrency: 1 },
      );
      const words = pipe(group.rules, Arr.filter(isWord), Arr.flatMap(wordFindings(files)));
      return [...Arr.flatten(native), ...words];
    });

const lint = (call: LintCall): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.forEach(call.groups, lintGroup(call), { concurrency: 1 }).pipe(Effect.map(Arr.flatten));

/**
 * @hime5 vpa-lintframe.test.words.words
 */
const words = defineLinter<WordRule, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "file",
  settings: OwnSchema,
  lint,
});

/**
 * @hime5 vpa-lintframe.test.words.whole
 */
const whole = defineLinter<WordRule, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "repository",
  settings: OwnSchema,
  lint,
});

/**
 * @hime5 vpa-lintframe.test.words.plugin
 */
const plugin = words.definePlugin({
  rules: {
    todo: words.defineRule({ meta: { description: "Leaves no TODO" }, word: "TODO" }),
    sibling: words.defineRule({
      meta: { description: "Reads other files", readsOtherFiles: true },
      word: "TODO",
    }),
  },
});

type Settings = Linter["settings"]["Type"];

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
const NATIVE = new URL("../test-plugin/Cargo.toml", import.meta.url).href;

/** @hime5 vpa-lintframe.test.define-linter.native-timeout */
const NATIVE_TIMEOUT = 600_000;

/** @hime5 vpa-lintframe.test.define-linter.long-ago */
const LONG_AGO = 1_577_836_800;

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
    yield* fs.makeDirectory(path.join(root, "node_modules")).pipe(Effect.orDie);
    yield* Effect.forEach(
      [...Rec.keys(FILES), "docs", "."],
      (file) => fs.utimes(path.join(root, file), LONG_AGO, LONG_AGO),
      { concurrency: 1 },
    ).pipe(Effect.orDie);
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

/** @hime5 vpa-lintframe.test.define-linter.plans */
const plans = Effect.gen(function* plans() {
  const root = yield* repository();
  const settings: Settings = {
    ...TODO,
    marker: "own",
    overrides: [{ files: ["docs/**"], rules: { "words/sibling": "error" } }],
  };
  const planned = yield* words.plan({
    key: "words",
    root,
    settings,
    files: ["docs/d.md", "docs/gone.md", "old/c.md", "a.md", "b.txt"],
  });
  const groups = pipe(
    planned.groups,
    Arr.map(({ files, rules }) => ({ files, rules: idsOf(rules) })),
  );
  deepStrictEqual(
    { ...planned, groups },
    {
      root,
      groups: [
        { files: ["docs/d.md", "docs/gone.md"], rules: ["words/sibling", "words/todo"] },
        { files: ["a.md"], rules: ["words/todo"] },
      ],
      settings: { marker: "own" },
      rules: 2,
    },
  );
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

/** @hime5 vpa-lintframe.test.define-linter.native-fix */
const nativeFix = Effect.gen(function* nativeFix() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repository();
  yield* fs.writeFileString(path.join(root, "a.md"), "\uFEFF😀あ TODO\n").pipe(Effect.orDie);
  const run: Run = {
    root,
    settings: { plugins: { rs: words.nativePlugin(NATIVE) }, rules: { "rs/no-todo": "error" } },
    given: ["a.md"],
  };
  const fixes = pipe(
    [yield* checked(run), yield* checked(run)],
    Arr.map(({ findings }) =>
      pipe(
        findings,
        Arr.map(({ fix }) => fix),
      ),
    ),
  );
  const start = "😀あ ".length;
  const done: Outcome["findings"][number]["fix"] = {
    range: [start, start + "TODO".length],
    text: "DONE",
  };
  deepStrictEqual(fixes, [[done], [done]]);
});

/** @hime5 vpa-lintframe.test.define-linter.published-name */
const PUBLISHED = "@scope/words";

/** @hime5 vpa-lintframe.test.define-linter.manifest */
const ManifestSchema = Schema.fromJsonString(
  Schema.Struct({ name: Schema.String, main: Schema.optionalKey(Schema.String) }),
);

/** @hime5 vpa-lintframe.test.define-linter.published */
interface Published {
  readonly entry: string;
  readonly addon: string;
}

const writeManifest = (
  file: string,
  manifest: typeof ManifestSchema.Type,
): Effect.Effect<void, never, FileSystem.FileSystem> =>
  Schema.encodeEffect(ManifestSchema)(manifest).pipe(
    Effect.flatMap((text) => FileSystem.FileSystem.use((fs) => fs.writeFileString(file, text))),
    Effect.orDie,
  );

const published = (built: string): Effect.Effect<Published, never, FixtureServices> =>
  Effect.gen(function* layout() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const modules = yield* fs
      .makeTempDirectoryScoped({ prefix: "vpa-lintframe-" })
      .pipe(Effect.orDie);
    const main = path.join(modules, "node_modules", PUBLISHED);
    const platformName = `${PUBLISHED}-${platformTarget()}`;
    const platform = path.join(modules, "node_modules", platformName);
    const file = addonFileOf("words");
    yield* Effect.all(
      [
        fs.makeDirectory(path.join(main, "dist"), { recursive: true }),
        fs.makeDirectory(platform, { recursive: true }),
        writeManifest(path.join(main, "package.json"), { name: PUBLISHED }),
        writeManifest(path.join(platform, "package.json"), { name: platformName, main: file }),
        fs.copyFile(built, path.join(platform, file)),
      ],
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    return { entry: path.join(main, "dist", "index.js"), addon: path.join(platform, file) };
  });

/** @hime5 vpa-lintframe.test.define-linter.platform-package */
const platformPackage = Effect.gen(function* platformPackage() {
  const built = yield* loadNativePlugin(NATIVE);
  const { entry, addon } = yield* published(
    Option.getOrThrow(Rec.get(built.rules, "no-todo")).native.file,
  );
  const loaded = yield* loadNativePlugin(pathToFileURL(entry).href);
  deepStrictEqual(
    pipe(
      Rec.toEntries(loaded.rules),
      Arr.map(([name, rule]) => [name, rule.meta.readsOtherFiles, rule.native.file] as const),
    ),
    [
      ["no-todo", false, addon],
      ["sees-siblings", true, addon],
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

  it.effect(
    "loads a published Rust plugin from its platform package with each rule's metadata",
    () => platformPackage,
    { timeout: NATIVE_TIMEOUT },
  );
});

layer(fixtureLayer)("the fix of a rule", (it) => {
  it.effect("keeps the fix of a Rust rule, counted in the text of the file", () => nativeFix, {
    timeout: NATIVE_TIMEOUT,
  });
});

layer(fixtureLayer)("a plan", (it) => {
  it.effect("groups the files that it is given without looking for them", () => plans);
});
