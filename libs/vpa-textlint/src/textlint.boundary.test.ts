import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { Settings, TextlintPreset } from "#/settings.ts";

import { lintTexts } from "./textlint.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

/** @hime5 vpa-textlint.test.textlint.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const clean = ({ findings }: Outcome): boolean => Arr.isReadonlyArrayEmpty(findings);

const mentions =
  (text: string) =>
  ({ findings }: Outcome): boolean =>
    pipe(
      findings,
      Arr.some(({ rule, file, message }) => Str.includes(text)(`${rule} ${file} ${message}`)),
    );

/** @hime5 vpa-textlint.test.textlint.document-start */
const DOCUMENT_START = 0;

/** @hime5 vpa-textlint.test.textlint.no-foo-rule */
const NO_FOO_RULE = lines(
  "module.exports = (context) => ({",
  "  [context.Syntax.Str](node) {",
  '    if (context.getSource(node).includes("foo")) {',
  '      context.report(node, new context.RuleError("foo is not allowed"));',
  "    }",
  "  },",
  "});",
);

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-textlint-" }).pipe(Effect.orDie);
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

/** @hime5 vpa-textlint.test.textlint.no-bar-rule */
const NO_BAR_RULE = lines(
  'import type { TextlintRuleModule } from "@textlint/types";',
  "",
  "const rule: TextlintRuleModule = (context) => ({",
  "  [context.Syntax.Str](node) {",
  '    if (context.getSource(node).includes("bar")) {',
  '      context.report(node, new context.RuleError("bar is not allowed"));',
  "    }",
  "  },",
  "});",
  "",
  "export default rule;",
);

/** @hime5 vpa-textlint.test.textlint.typescript-files */
const TYPESCRIPT_FILES = {
  "node_modules/textlint-rule-no-bar/package.json": toJson({
    name: "textlint-rule-no-bar",
    type: "module",
    main: "./src/index.ts",
  }),
  "node_modules/textlint-rule-no-bar/src/index.ts": NO_BAR_RULE,
  "bar.md": "# Bar\n\nThis line says bar.\n",
};

/** @hime5 vpa-textlint.test.textlint.files */
const FILES = {
  "node_modules/textlint-rule-no-foo/package.json": toJson({
    name: "textlint-rule-no-foo",
    main: "index.js",
  }),
  "node_modules/textlint-rule-no-foo/index.js": NO_FOO_RULE,
  "clean.md": "# Clean\n\nNothing to see here.\n",
  "dirty.md": "# Dirty\n\nThis line says foo.\n",
};

/** @hime5 vpa-textlint.test.textlint.no-foo */
const NO_FOO = { rules: { "no-foo": true } };

/** @hime5 vpa-textlint.test.textlint.reports-broken-rules */
const reportsBrokenRules = Effect.gen(function* reportsBrokenRules() {
  const root = yield* directoryWith(FILES);
  const report = yield* lintTexts(NO_FOO, root, ["clean.md", "dirty.md"]);
  assertFalse(clean(report));
  assertTrue(mentions("foo is not allowed")(report));
  assertTrue(mentions("dirty.md")(report));
  assertFalse(mentions("clean.md")(report));
});

/** @hime5 vpa-textlint.test.textlint.passes-clean-files */
const passesCleanFiles = Effect.gen(function* passesCleanFiles() {
  const root = yield* directoryWith(FILES);
  const report = yield* lintTexts(NO_FOO, root, ["clean.md"]);
  assertTrue(clean(report));
});

/** @hime5 vpa-textlint.test.textlint.passes-no-files */
const passesNoFiles = Effect.gen(function* passesNoFiles() {
  const root = yield* directoryWith(FILES);
  const report = yield* lintTexts(NO_FOO, root, []);
  assertTrue(clean(report));
});

/** @hime5 vpa-textlint.test.textlint.loads-typescript-rules */
const loadsTypeScriptRules = Effect.gen(function* loadsTypeScriptRules() {
  const root = yield* directoryWith(TYPESCRIPT_FILES);
  const report = yield* lintTexts({ rules: { "no-bar": true } }, root, ["bar.md"]);
  assertFalse(clean(report));
  assertTrue(mentions("bar is not allowed")(report));
});

/** @hime5 vpa-textlint.test.textlint.no-baz */
const noBaz: TextlintPreset["rules"][string] = (context) => ({
  [context.Syntax.Str](node): void {
    if (Str.includes("baz")(context.getSource(node))) {
      context.report(node, new context.RuleError("baz is not allowed"));
    }
  },
});

/** @hime5 vpa-textlint.test.textlint.baz-preset */
const BAZ_PRESET: TextlintPreset = { rules: { "no-baz": noBaz }, rulesConfig: { "no-baz": true } };

/** @hime5 vpa-textlint.test.textlint.baz-files */
const BAZ_FILES = { "baz.md": "# Baz\n\nThis line says baz.\n" };

/** @hime5 vpa-textlint.test.textlint.runs-given-presets */
const runsGivenPresets = Effect.gen(function* runsGivenPresets() {
  const root = yield* directoryWith(BAZ_FILES);
  const config = { presets: { "preset-baz": BAZ_PRESET }, rules: { "preset-baz": true } };
  const report = yield* lintTexts(config, root, ["baz.md"]);
  assertFalse(clean(report));
  assertTrue(mentions("baz is not allowed")(report));
  assertTrue(mentions("baz/no-baz")(report));
});

const correctingRule: Exclude<TextlintPreset["rules"][string], { readonly linter: unknown }> = (
  context,
) => ({
  [context.Syntax.Str](node): void {
    const fix = context.fixer.replaceText(node, "bar");
    context.report(node, new context.RuleError("say bar", { fix }));
  },
});

/** @hime5 vpa-textlint.test.textlint.correcting-preset */
const CORRECTING_PRESET: TextlintPreset = {
  rules: { "say-bar": { linter: correctingRule, fixer: correctingRule } },
  rulesConfig: { "say-bar": true },
};

/** @hime5 vpa-textlint.test.textlint.keeps-fixes */
const keepsFixes = Effect.gen(function* keepsFixes() {
  const root = yield* directoryWith({ "foo.md": "あ\n" });
  const config = { presets: { correcting: CORRECTING_PRESET }, rules: { correcting: true } };
  const { findings } = yield* lintTexts(config, root, ["foo.md"]);
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ fix }) => fix),
    ),
    [{ range: [DOCUMENT_START, "あ".length], text: "bar" }],
  );
});

/** @hime5 vpa-textlint.test.textlint.turns-off-preset-rules */
const turnsOffPresetRules = Effect.gen(function* turnsOffPresetRules() {
  const root = yield* directoryWith(BAZ_FILES);
  const config = {
    presets: { "preset-baz": BAZ_PRESET },
    rules: { "preset-baz": { "no-baz": false } },
  };
  const report = yield* lintTexts(config, root, ["baz.md"]);
  assertTrue(clean(report));
});

const ignoreMarked: NonNullable<Settings["filterModules"]>[string] = (context) => ({
  [`${context.Syntax.Document}:exit`](): void {
    const text = context.getSource();
    if (Str.includes("IGNORE-FOO")(text)) {
      context.shouldIgnore([DOCUMENT_START, text.length], { ruleId: "no-foo" });
    }
  },
});

/** @hime5 vpa-textlint.test.textlint.filter-files */
const FILTER_FILES = {
  ...FILES,
  "marked.md": "# Marked\n\nIGNORE-FOO This line says foo.\n",
  "stale.md": "# Stale\n\nIGNORE-FOO Nothing to hide.\n",
};

/** @hime5 vpa-textlint.test.textlint.filtered */
const FILTERED = {
  rules: { "no-foo": true },
  filterModules: { comments: ignoreMarked },
  filters: { comments: true },
};

const ignoreAllMarked: NonNullable<Settings["filterModules"]>[string] = (context) => ({
  [`${context.Syntax.Document}:exit`](): void {
    const text = context.getSource();
    if (Str.includes("IGNORE-FOO")(text)) {
      context.shouldIgnore([DOCUMENT_START, text.length], {});
    }
  },
});

/** @hime5 vpa-textlint.test.textlint.allowed */
const ALLOWED = {
  rules: { "no-foo": true },
  filterModules: { allowlist: ignoreAllMarked },
  filters: { allowlist: true },
  reportUnusedDirectives: true,
};

/** @hime5 vpa-textlint.test.textlint.reports-only-comment-directives */
const reportsOnlyCommentDirectives = Effect.gen(function* reportsOnlyCommentDirectives() {
  const root = yield* directoryWith(FILTER_FILES);
  const report = yield* lintTexts(ALLOWED, root, ["marked.md", "stale.md"]);
  assertTrue(clean(report));
});

/** @hime5 vpa-textlint.test.textlint.applies-given-filters */
const appliesGivenFilters = Effect.gen(function* appliesGivenFilters() {
  const root = yield* directoryWith(FILTER_FILES);
  const report = yield* lintTexts(FILTERED, root, ["marked.md", "dirty.md"]);
  assertFalse(clean(report));
  assertTrue(mentions("dirty.md")(report));
  assertFalse(mentions("marked.md")(report));
});

/** @hime5 vpa-textlint.test.textlint.reports-unused-directives */
const reportsUnusedDirectives = Effect.gen(function* reportsUnusedDirectives() {
  const root = yield* directoryWith(FILTER_FILES);
  const quiet = yield* lintTexts(FILTERED, root, ["marked.md", "stale.md"]);
  assertTrue(clean(quiet));
  const report = yield* lintTexts({ ...FILTERED, reportUnusedDirectives: true }, root, [
    "marked.md",
    "stale.md",
  ]);
  assertFalse(clean(report));
  assertTrue(mentions("stale.md")(report));
  assertTrue(mentions("hides no message of no-foo")(report));
  assertFalse(mentions("marked.md")(report));
});

type TextlintPlugin = NonNullable<Settings["pluginModules"]>[string];

type Processing = ReturnType<InstanceType<TextlintPlugin["Processor"]>["processor"]>;

/** @hime5 vpa-textlint.test.textlint.document-head */
const DOCUMENT_HEAD = { line: 1, column: 0 };

/** @hime5 vpa-textlint.test.textlint.blank-processing */
const blankProcessing: Processing = {
  preProcess: (text) => ({
    type: "Document",
    raw: text,
    range: [DOCUMENT_START, text.length],
    loc: { start: DOCUMENT_HEAD, end: DOCUMENT_HEAD },
    children: [],
  }),
  postProcess: (messages, filePath) => ({ messages, filePath: filePath ?? "" }),
};

class Blank {
  private readonly extensions = [".md"];

  private readonly processing = blankProcessing;

  public availableExtensions(): string[] {
    return [...this.extensions];
  }

  public processor(): Processing {
    return this.processing;
  }
}

/** @hime5 vpa-textlint.test.textlint.blanking */
const BLANKING: TextlintPlugin = { Processor: Blank };

/** @hime5 vpa-textlint.test.textlint.runs-given-plugins-first */
const runsGivenPluginsFirst = Effect.gen(function* runsGivenPluginsFirst() {
  const root = yield* directoryWith(FILES);
  const config = { ...NO_FOO, pluginModules: { blank: BLANKING } };
  const unparsed = yield* lintTexts(config, root, ["dirty.md"]);
  assertFalse(clean(unparsed));
  const parsed = yield* lintTexts({ ...config, plugins: { blank: true } }, root, ["dirty.md"]);
  assertTrue(clean(parsed));
});

layer(fixtureLayer)("linting text", (it) => {
  it.effect(
    "parses with the plugins given as modules before the built-in ones",
    () => runsGivenPluginsFirst,
  );

  it.effect("runs the filters given as modules", () => appliesGivenFilters);

  it.effect("reports a directive that hides no message", () => reportsUnusedDirectives);

  it.effect(
    "reports only the directives of comments, not what another filter leaves out",
    () => reportsOnlyCommentDirectives,
  );

  it.effect("runs the rules of presets given as modules", () => runsGivenPresets);

  it.effect("skips preset rules turned off in the config", () => turnsOffPresetRules);

  it.effect("runs the rules named in the config over Markdown files", () => reportsBrokenRules);

  it.effect("passes when no file breaks a rule", () => passesCleanFiles);

  it.effect("passes when there is no file to check", () => passesNoFiles);

  it.effect("loads rules written in TypeScript from node_modules", () => loadsTypeScriptRules);
});

layer(fixtureLayer)("the fix of a textlint rule", (it) => {
  it.effect("comes with the finding, counted in the text of the file", () => keepsFixes);
});
