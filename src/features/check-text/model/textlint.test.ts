import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/masseater-utils/text";
import { Effect, String as Str } from "effect";

import type { TextlintPreset } from "#/shared/config/index.test.support.ts";
import type { TextlintConfig } from "#/shared/config/index.ts";
import { NO_FOO_RULE, directoryWith, lines } from "#/shared/lib/fixture.test.support.ts";
import { formatFindings } from "#/shared/lib/report.ts";

import { lintTexts } from "./textlint.ts";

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

const TYPESCRIPT_FILES = {
  "node_modules/textlint-rule-no-bar/package.json": toJson({
    name: "textlint-rule-no-bar",
    type: "module",
    main: "./src/index.ts",
  }),
  "node_modules/textlint-rule-no-bar/src/index.ts": NO_BAR_RULE,
  "bar.md": "# Bar\n\nThis line says bar.\n",
};

const FILES = {
  "node_modules/textlint-rule-no-foo/package.json": toJson({
    name: "textlint-rule-no-foo",
    main: "index.js",
  }),
  "node_modules/textlint-rule-no-foo/index.js": NO_FOO_RULE,
  "clean.md": "# Clean\n\nNothing to see here.\n",
  "dirty.md": "# Dirty\n\nThis line says foo.\n",
};

const NO_FOO = { rules: { "no-foo": true } };

const reportsBrokenRules = Effect.gen(function* reportsBrokenRules() {
  const root = yield* directoryWith(FILES);
  const report = yield* lintTexts(NO_FOO, root, ["clean.md", "dirty.md"]);
  assertFalse(report.valid);
  assertTrue(Str.includes("foo is not allowed")(formatFindings(report.findings)));
  assertTrue(Str.includes("dirty.md")(formatFindings(report.findings)));
  assertFalse(Str.includes("clean.md")(formatFindings(report.findings)));
});

const passesCleanFiles = Effect.gen(function* passesCleanFiles() {
  const root = yield* directoryWith(FILES);
  assertTrue((yield* lintTexts(NO_FOO, root, ["clean.md"])).valid);
});

const loadsTypeScriptRules = Effect.gen(function* loadsTypeScriptRules() {
  const root = yield* directoryWith(TYPESCRIPT_FILES);
  const report = yield* lintTexts({ rules: { "no-bar": true } }, root, ["bar.md"]);
  assertFalse(report.valid);
  assertTrue(Str.includes("bar is not allowed")(formatFindings(report.findings)));
});

const noBaz: TextlintPreset["rules"][string] = (context) => ({
  [context.Syntax.Str](node): void {
    if (Str.includes("baz")(context.getSource(node))) {
      context.report(node, new context.RuleError("baz is not allowed"));
    }
  },
});

const BAZ_PRESET: TextlintPreset = { rules: { "no-baz": noBaz }, rulesConfig: { "no-baz": true } };

const BAZ_FILES = { "baz.md": "# Baz\n\nThis line says baz.\n" };

const runsGivenPresets = Effect.gen(function* runsGivenPresets() {
  const root = yield* directoryWith(BAZ_FILES);
  const config = { presets: { "preset-baz": BAZ_PRESET }, rules: { "preset-baz": true } };
  const report = yield* lintTexts(config, root, ["baz.md"]);
  assertFalse(report.valid);
  assertTrue(Str.includes("baz is not allowed")(formatFindings(report.findings)));
  assertTrue(Str.includes("  baz/no-baz")(formatFindings(report.findings)));
});

const turnsOffPresetRules = Effect.gen(function* turnsOffPresetRules() {
  const root = yield* directoryWith(BAZ_FILES);
  const config = {
    presets: { "preset-baz": BAZ_PRESET },
    rules: { "preset-baz": { "no-baz": false } },
  };
  assertTrue((yield* lintTexts(config, root, ["baz.md"])).valid);
});

const DOCUMENT_START = 0;

const ignoreMarked: NonNullable<TextlintConfig["filterModules"]>[string] = (context) => ({
  [`${context.Syntax.Document}:exit`](): void {
    const text = context.getSource();
    if (Str.includes("IGNORE-FOO")(text)) {
      context.shouldIgnore([DOCUMENT_START, text.length], { ruleId: "no-foo" });
    }
  },
});

const FILTER_FILES = {
  ...FILES,
  "marked.md": "# Marked\n\nIGNORE-FOO This line says foo.\n",
  "stale.md": "# Stale\n\nIGNORE-FOO Nothing to hide.\n",
};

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

const ALLOWED = {
  rules: { "no-foo": true },
  filterModules: { allowlist: ignoreAllMarked },
  filters: { allowlist: true },
  reportUnusedDirectives: true,
};

const reportsOnlyCommentDirectives = Effect.gen(function* reportsOnlyCommentDirectives() {
  const root = yield* directoryWith(FILTER_FILES);
  const report = yield* lintTexts(ALLOWED, root, ["marked.md", "stale.md"]);
  assertTrue(report.valid);
});

const appliesGivenFilters = Effect.gen(function* appliesGivenFilters() {
  const root = yield* directoryWith(FILTER_FILES);
  const report = yield* lintTexts(FILTERED, root, ["marked.md", "dirty.md"]);
  assertFalse(report.valid);
  assertTrue(Str.includes("dirty.md")(formatFindings(report.findings)));
  assertFalse(Str.includes("marked.md")(formatFindings(report.findings)));
});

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

const DOCUMENT_HEAD = { line: 1, column: 0 };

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

const BLANKING: TextlintPlugin = { Processor: Blank };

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
