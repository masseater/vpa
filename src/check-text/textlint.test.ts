import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Effect, String as Str } from "effect";

import type { TextlintPreset } from "#/config/index.test.support.ts";
import type { TextlintConfig } from "#/config/index.ts";
import { NO_FOO_RULE, directoryWith, lines } from "#/fixture.test.support.ts";
import { formatFindings } from "#/report.ts";

import { lintTexts } from "./textlint.ts";

/** @hime5 vite-plus-adopt.test.textlint.no-bar-rule TypeScript source of a textlint rule that reports any text containing bar, to check rules written in TypeScript load. */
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

/** @hime5 vite-plus-adopt.test.textlint.typescript-files Fixture repository with the TypeScript bar rule installed in node_modules and a Markdown file that breaks it. */
const TYPESCRIPT_FILES = {
  "node_modules/textlint-rule-no-bar/package.json": toJson({
    name: "textlint-rule-no-bar",
    type: "module",
    main: "./src/index.ts",
  }),
  "node_modules/textlint-rule-no-bar/src/index.ts": NO_BAR_RULE,
  "bar.md": "# Bar\n\nThis line says bar.\n",
};

/** @hime5 vite-plus-adopt.test.textlint.files Fixture repository with the foo rule installed and one clean and one dirty Markdown file. */
const FILES = {
  "node_modules/textlint-rule-no-foo/package.json": toJson({
    name: "textlint-rule-no-foo",
    main: "index.js",
  }),
  "node_modules/textlint-rule-no-foo/index.js": NO_FOO_RULE,
  "clean.md": "# Clean\n\nNothing to see here.\n",
  "dirty.md": "# Dirty\n\nThis line says foo.\n",
};

/** @hime5 vite-plus-adopt.test.textlint.no-foo Config that turns on only the foo rule. */
const NO_FOO = { rules: { "no-foo": true } };

/** @hime5 vite-plus-adopt.test.textlint.reports-broken-rules Checks that a rule named in the config reports the file that breaks it and not the clean one. */
const reportsBrokenRules = Effect.gen(function* reportsBrokenRules() {
  const root = yield* directoryWith(FILES);
  const report = yield* lintTexts(NO_FOO, root, ["clean.md", "dirty.md"]);
  assertFalse(report.valid);
  assertTrue(Str.includes("foo is not allowed")(formatFindings(report.findings)));
  assertTrue(Str.includes("dirty.md")(formatFindings(report.findings)));
  assertFalse(Str.includes("clean.md")(formatFindings(report.findings)));
});

/** @hime5 vite-plus-adopt.test.textlint.passes-clean-files Checks that linting passes when no file breaks a rule. */
const passesCleanFiles = Effect.gen(function* passesCleanFiles() {
  const root = yield* directoryWith(FILES);
  assertTrue((yield* lintTexts(NO_FOO, root, ["clean.md"])).valid);
});

/** @hime5 vite-plus-adopt.test.textlint.loads-typescript-rules Checks that a rule written in TypeScript is loaded from node_modules and reports. */
const loadsTypeScriptRules = Effect.gen(function* loadsTypeScriptRules() {
  const root = yield* directoryWith(TYPESCRIPT_FILES);
  const report = yield* lintTexts({ rules: { "no-bar": true } }, root, ["bar.md"]);
  assertFalse(report.valid);
  assertTrue(Str.includes("bar is not allowed")(formatFindings(report.findings)));
});

/** @hime5 vite-plus-adopt.test.textlint.no-baz Rule given as a module that reports any text containing baz. */
const noBaz: TextlintPreset["rules"][string] = (context) => ({
  [context.Syntax.Str](node): void {
    if (Str.includes("baz")(context.getSource(node))) {
      context.report(node, new context.RuleError("baz is not allowed"));
    }
  },
});

/** @hime5 vite-plus-adopt.test.textlint.baz-preset Preset given as a module that holds and enables the baz rule. */
const BAZ_PRESET: TextlintPreset = { rules: { "no-baz": noBaz }, rulesConfig: { "no-baz": true } };

/** @hime5 vite-plus-adopt.test.textlint.baz-files Fixture with a Markdown file that breaks the baz rule. */
const BAZ_FILES = { "baz.md": "# Baz\n\nThis line says baz.\n" };

/** @hime5 vite-plus-adopt.test.textlint.runs-given-presets Checks that the rules of a preset given as a module run and are reported under the preset's name. */
const runsGivenPresets = Effect.gen(function* runsGivenPresets() {
  const root = yield* directoryWith(BAZ_FILES);
  const config = { presets: { "preset-baz": BAZ_PRESET }, rules: { "preset-baz": true } };
  const report = yield* lintTexts(config, root, ["baz.md"]);
  assertFalse(report.valid);
  assertTrue(Str.includes("baz is not allowed")(formatFindings(report.findings)));
  assertTrue(Str.includes("  baz/no-baz")(formatFindings(report.findings)));
});

/** @hime5 vite-plus-adopt.test.textlint.turns-off-preset-rules Checks that a preset rule turned off in the config does not run. */
const turnsOffPresetRules = Effect.gen(function* turnsOffPresetRules() {
  const root = yield* directoryWith(BAZ_FILES);
  const config = {
    presets: { "preset-baz": BAZ_PRESET },
    rules: { "preset-baz": { "no-baz": false } },
  };
  assertTrue((yield* lintTexts(config, root, ["baz.md"])).valid);
});

/** @hime5 vite-plus-adopt.test.textlint.document-start Offset of the start of a document, for ranges that cover a whole file. */
const DOCUMENT_START = 0;

const ignoreMarked: NonNullable<TextlintConfig["filterModules"]>[string] = (context) => ({
  [`${context.Syntax.Document}:exit`](): void {
    const text = context.getSource();
    if (Str.includes("IGNORE-FOO")(text)) {
      context.shouldIgnore([DOCUMENT_START, text.length], { ruleId: "no-foo" });
    }
  },
});

/** @hime5 vite-plus-adopt.test.textlint.filter-files Fixture repository adding a marked file that breaks the foo rule and a marked file that breaks nothing. */
const FILTER_FILES = {
  ...FILES,
  "marked.md": "# Marked\n\nIGNORE-FOO This line says foo.\n",
  "stale.md": "# Stale\n\nIGNORE-FOO Nothing to hide.\n",
};

/** @hime5 vite-plus-adopt.test.textlint.filtered Config that runs the foo rule with the marker filter enabled as comments. */
const FILTERED = {
  rules: { "no-foo": true },
  filterModules: { comments: ignoreMarked },
  filters: { comments: true },
};

const ignoreAllMarked: NonNullable<TextlintConfig["filterModules"]>[string] = (context) => ({
  [`${context.Syntax.Document}:exit`](): void {
    const text = context.getSource();
    if (Str.includes("IGNORE-FOO")(text)) {
      context.shouldIgnore([DOCUMENT_START, text.length], {});
    }
  },
});

/** @hime5 vite-plus-adopt.test.textlint.allowed Config that runs the foo rule behind the allowlist filter and reports unused directives. */
const ALLOWED = {
  rules: { "no-foo": true },
  filterModules: { allowlist: ignoreAllMarked },
  filters: { allowlist: true },
  reportUnusedDirectives: true,
};

/** @hime5 vite-plus-adopt.test.textlint.reports-only-comment-directives Checks that unused directives are reported only for the comments filter, not for another filter that hides nothing. */
const reportsOnlyCommentDirectives = Effect.gen(function* reportsOnlyCommentDirectives() {
  const root = yield* directoryWith(FILTER_FILES);
  const report = yield* lintTexts(ALLOWED, root, ["marked.md", "stale.md"]);
  assertTrue(report.valid);
});

/** @hime5 vite-plus-adopt.test.textlint.applies-given-filters Checks that a filter given as a module hides messages in marked files while others are still reported. */
const appliesGivenFilters = Effect.gen(function* appliesGivenFilters() {
  const root = yield* directoryWith(FILTER_FILES);
  const report = yield* lintTexts(FILTERED, root, ["marked.md", "dirty.md"]);
  assertFalse(report.valid);
  assertTrue(Str.includes("dirty.md")(formatFindings(report.findings)));
  assertFalse(Str.includes("marked.md")(formatFindings(report.findings)));
});

/** @hime5 vite-plus-adopt.test.textlint.reports-unused-directives Checks that a marker hiding no message is reported only when unused directives are asked for. */
const reportsUnusedDirectives = Effect.gen(function* reportsUnusedDirectives() {
  const root = yield* directoryWith(FILTER_FILES);
  const quiet = yield* lintTexts(FILTERED, root, ["marked.md", "stale.md"]);
  assertTrue(quiet.valid);
  const report = yield* lintTexts({ ...FILTERED, reportUnusedDirectives: true }, root, [
    "marked.md",
    "stale.md",
  ]);
  assertFalse(report.valid);
  assertTrue(Str.includes("stale.md")(formatFindings(report.findings)));
  assertTrue(Str.includes("hides no message of no-foo")(formatFindings(report.findings)));
  assertFalse(Str.includes("marked.md")(formatFindings(report.findings)));
});

type TextlintPlugin = NonNullable<TextlintConfig["pluginModules"]>[string];

type Processing = ReturnType<InstanceType<TextlintPlugin["Processor"]>["processor"]>;

/** @hime5 vite-plus-adopt.test.textlint.document-head Position of the first character of a document. */
const DOCUMENT_HEAD = { line: 1, column: 0 };

/** @hime5 vite-plus-adopt.test.textlint.blank-processing Processing that parses every file into an empty document, so no rule sees its text. */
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

/** @hime5 vite-plus-adopt.test.textlint.blanking Plugin given as a module that blanks Markdown files. */
const BLANKING: TextlintPlugin = { Processor: Blank };

/** @hime5 vite-plus-adopt.test.textlint.runs-given-plugins-first Checks that an enabled plugin given as a module parses files before the built-in Markdown plugin. */
const runsGivenPluginsFirst = Effect.gen(function* runsGivenPluginsFirst() {
  const root = yield* directoryWith(FILES);
  const config = { ...NO_FOO, pluginModules: { blank: BLANKING } };
  assertFalse((yield* lintTexts(config, root, ["dirty.md"])).valid);
  assertTrue((yield* lintTexts({ ...config, plugins: { blank: true } }, root, ["dirty.md"])).valid);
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

  it.effect("loads rules written in TypeScript from node_modules", () => loadsTypeScriptRules);
});
