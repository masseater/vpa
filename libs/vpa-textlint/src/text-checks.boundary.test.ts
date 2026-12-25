import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import { checkTool, fixTool } from "@r_masseater/vpa/run";
import { loadPackagesFromRawConfig } from "@textlint/config-loader";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Order,
  Path,
  Predicate,
  Record as Rec,
  String as Str,
  Tuple,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { textlint } from "./index.ts";

type Outcome = Effect.Success<ReturnType<typeof checkTool>>;

type Failure = Effect.Error<ReturnType<typeof checkTool>>;

type LoadedRule = Extract<
  Awaited<ReturnType<typeof loadPackagesFromRawConfig>>,
  { readonly ok: true }
>["config"]["rules"][number];

type RuleInPreset = Extract<LoadedRule, { readonly type: "RuleInPreset" }>;

/** @hime5 vpa-textlint.test.text-checks.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-textlint.test.text-checks.files */
type Files = Readonly<Record<string, string>>;

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

/** @hime5 vpa-textlint.test.text-checks.modules */
const MODULES = lines(
  "const word = (from, to) => {",
  "  const rule = (context) => ({",
  "    [context.Syntax.Str](node) {",
  "      const text = context.getSource(node);",
  "      for (let start = text.indexOf(from); start >= 0; start = text.indexOf(from, start + 1)) {",
  "        const range = [start, start + from.length];",
  "        const padding = context.locator.range(range);",
  "        const fix = context.fixer.replaceTextRange(range, to);",
  '        context.report(node, new context.RuleError("not this word", { padding, fix }));',
  "      }",
  "    },",
  "  });",
  "  return { linter: rule, fixer: rule };",
  "};",
  'export const one = { rules: { foo: word("foo", "good") }, rulesConfig: { foo: true } };',
  'export const two = { rules: { bar: word("bar", "best") }, rulesConfig: {} };',
  "export const comments = (context) => ({",
  "  [context.Syntax.Html](node) {",
  '    const [, , ruleId] = context.getSource(node).split(" ");',
  "    context.shouldIgnore([node.range[0], context.getSource().length], { ruleId });",
  "  },",
  "});",
);

const configWith = (settings: string): string =>
  lines(
    'import { comments, one, two } from "./modules.mjs";',
    "const presets = { one, two };",
    "const filterModules = { comments };",
    "const offIn = (modules) => Object.fromEntries(Object.keys(modules).map((name) => [name, false]));",
    `const given = { ${settings} };`,
    "const rules = { ...offIn(presets), ...given.rules };",
    "const filters = { ...offIn(filterModules), ...given.filters };",
    "export default { textlint: { presets, filterModules, ...given, rules, filters } };",
  );

const projectWith = (
  settings: string,
  files: Files,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* project() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-textlint-" });
    const written = { "modules.mjs": MODULES, "vite.config.ts": configWith(settings), ...files };
    yield* Effect.forEach(
      Rec.toEntries(written),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    );
    yield* spawner.exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    return root;
  }).pipe(Effect.orDie);

const checked = (
  root: string,
  given: readonly string[] = [],
): Effect.Effect<Outcome, Failure, FixtureServices> => checkTool(textlint(), root, given);

const sorted = (texts: readonly string[]): readonly string[] =>
  pipe(
    texts,
    Arr.sortWith((text) => text, Order.String),
  );

const placesOf = ({ findings }: Outcome): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ rule, file, line, column }) => `${rule} ${file}:${String(line)}:${String(column)}`),
    sorted,
  );

/** @hime5 vpa-textlint.test.text-checks.dirty */
const DIRTY = "A line that says foo.\n";

/** @hime5 vpa-textlint.test.text-checks.names */
const NAMES = [
  ".md",
  "[id].md",
  "(group)/page.md",
  String.raw`back\slash.md`,
  "packages/node_modules/readme.md",
  "with space.md",
  "日本語.md",
];

/** @hime5 vpa-textlint.test.text-checks.lints-every-name */
const lintsEveryName = Effect.gen(function* lintsEveryName() {
  const left = ["CHANGELOG.md", "docs/old/plan.md", "hidden.md", "plain.txt"];
  const files = Rec.fromIterableWith([...NAMES, ...left], (name) => Tuple.make(name, DIRTY));
  const root = yield* projectWith(
    'ignores: ["CHANGELOG.md", "docs/old/**"], rules: { one: true, two: false }',
    { ...files, ".gitignore": "hidden.md\n" },
  );
  const outcome = yield* checked(root);
  deepStrictEqual(
    placesOf(outcome),
    pipe(
      NAMES,
      Arr.map((name) => `one/foo ${name}:1:18`),
      sorted,
    ),
  );
  deepStrictEqual(outcome.files, NAMES.length);
});

/** @hime5 vpa-textlint.test.text-checks.notes */
const NOTES: Files = {
  "guide.md": DIRTY,
  "notes/a.txt": DIRTY,
  "notes/b.md": DIRTY,
  "notes/c.md": DIRTY,
};

/** @hime5 vpa-textlint.test.text-checks.lints-the-given-files */
const lintsTheGivenFiles = Effect.gen(function* lintsTheGivenFiles() {
  const root = yield* projectWith('ignores: ["notes/c.md"], rules: { one: true }', NOTES);
  const outcomes = yield* Effect.forEach(
    [["guide.md", "notes/b.md"], ["notes"], ["*.md"]],
    (given) => checked(root, given),
    { concurrency: 1 },
  );
  deepStrictEqual(pipe(outcomes, Arr.map(placesOf)), [
    ["one/foo guide.md:1:18", "one/foo notes/b.md:1:18"],
    ["one/foo notes/b.md:1:18"],
    ["one/foo guide.md:1:18", "one/foo notes/b.md:1:18"],
  ]);
});

/** @hime5 vpa-textlint.test.text-checks.refuses-other-paths */
const refusesOtherPaths = Effect.gen(function* refusesOtherPaths() {
  const root = yield* projectWith('ignores: ["notes/c.md"], rules: { one: true }', NOTES);
  const given = ["guide.md", "notes/none.md", "notes/a.txt", "notes/c.md"];
  const { message } = yield* Effect.flip(checked(root, given));
  deepStrictEqual(Str.split(message, "\n"), [
    "渡したパスに検査するファイルが無い",
    "  notes/none.md に当たるファイルが Git の一覧に無い",
    "  notes/a.txt は textlint の対象ではない",
    "  notes/c.md は textlint の対象ではない",
  ]);
});

/** @hime5 vpa-textlint.test.text-checks.own-files */
const OWN_FILES: Files = {
  ".textlintignore": "",
  ".textlintrc": "{}\n",
  "docs/.textlintrc.json": "{}\n",
  "package.json": toJson({ name: "fixture", textlint: {} }),
};

/** @hime5 vpa-textlint.test.text-checks.refuses-own-files */
const refusesOwnFiles = Effect.gen(function* refusesOwnFiles() {
  const root = yield* projectWith("rules: { one: true }", { ...NOTES, ...OWN_FILES });
  const { message } = yield* Effect.flip(checked(root));
  deepStrictEqual(Str.split(message, "\n"), [
    "vite.config.ts の外に設定がある。必要なものを vite.config.ts の textlint に移して消す",
    "  .textlintignore",
    "  .textlintrc",
    "  docs/.textlintrc.json",
    "  package.json の textlint",
  ]);
});

/** @hime5 vpa-textlint.test.text-checks.first-byte */
const FIRST_BYTE = 1;

/** @hime5 vpa-textlint.test.text-checks.reports-unread-files */
const reportsUnreadFiles = Effect.gen(function* reportsUnreadFiles() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* projectWith("rules: { one: true }", { "guide.md": DIRTY });
  const cut = new TextEncoder().encode("é foo").subarray(FIRST_BYTE);
  yield* fs.writeFile(path.join(root, "cut.md"), cut);
  const { findings, files } = yield* checked(root);
  deepStrictEqual(
    pipe(
      findings,
      Arr.filter(({ rule }) => rule !== "one/foo"),
    ),
    [
      {
        rule: "not-utf-8",
        file: "cut.md",
        message: "This file is not UTF-8, so no rule could read it. Convert it to UTF-8.",
      },
    ],
  );
  deepStrictEqual(files, findings.length);
});

/** @hime5 vpa-textlint.test.text-checks.no-preset */
const NO_PRESET = "a textlint preset with rules and rulesConfig";

/** @hime5 vpa-textlint.test.text-checks.no-comments */
const NO_COMMENTS = "filters の comments が有効でないと何も調べない";

/** @hime5 vpa-textlint.test.text-checks.refused */
const REFUSED: Files = {
  "rule: { one: true }": 'at ["rule"]',
  "rules: { one: true }, sources: []": 'at ["sources"]',
  "rules: { one: true }, plugins: {}": 'at ["plugins"]',
  "rules: { one: true }, pluginModules: {}": 'at ["pluginModules"]',
  'rules: { one: true }, ignores: ["!guide.md"]':
    'a glob without a leading !, because an ignored file cannot be taken back\n  at ["ignores"][0]',
  'rules: { one: true }, ignores: ["**"]': "検査するファイルが 0 件",
  "rules: { one: true }, presets: { one: {} }": 'at ["presets"]["one"]',
  "rules: { one: true }, presets: { one: { rules: 1, rulesConfig: {} } }": NO_PRESET,
  "rules: { one: true }, presets: { one: { rules: { foo: 1 }, rulesConfig: {} } }": NO_PRESET,
  "rules: { one: true }, presets: { one: { rules: { foo: { linter: 1 } }, rulesConfig: {} } }":
    NO_PRESET,
  "rules: { one: true }, presets: { one: { rules: one.rules } }": NO_PRESET,
  "rules: { one: true }, presets: { one: { rules: one.rules, rulesConfig: 1 } }": NO_PRESET,
  "rules: { one: true }, filterModules: { comments: {} }":
    'a textlint filter rule, which is a function\n  at ["filterModules"]["comments"]',
  "rules: { one: true }, presets: { one, other: two }":
    'a module that rules names, with false to keep it off\n  at ["presets"]["other"]',
  "rules: { one: true }, filterModules: { comments, other: comments }":
    'a module that filters names, with false to keep it off\n  at ["filterModules"]["other"]',
  "rules: { one: 1 }": 'true, false or options\n  at ["rules"]["one"]',
  "rules: { one: { fooo: false } }": "rules.one.fooo",
  'rules: { one: { foo: "off" } }': "rules.one.foo",
  "rules: { one: true, ones: true }": '"ones" is not found',
  "rules: { one: true }, filters: { comment: true }": '"comment" is not found',
  "rules: { one: { foo: false } }": "有効なルールが 0 個",
  "rules: { one: true }, reportUnusedDirectives: true": NO_COMMENTS,
  "rules: { one: true }, filterModules: { comments, notes: comments }, filters: { notes: true }, reportUnusedDirectives: true":
    NO_COMMENTS,
};

/** @hime5 vpa-textlint.test.text-checks.refuses-what-cannot-take-effect */
const refusesWhatCannotTakeEffect = Effect.gen(function* refusesWhatCannotTakeEffect() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* projectWith("", NOTES);
  const messages = yield* Effect.forEach(
    Rec.toEntries(REFUSED),
    ([settings, reason]) =>
      fs.writeFileString(path.join(root, "vite.config.ts"), configWith(settings)).pipe(
        Effect.andThen(checked(root)),
        Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "passed" }),
        Effect.map((message) => ({ settings, message, isTold: Str.includes(reason)(message) })),
      ),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      messages,
      Arr.filter(({ isTold }) => !isTold),
    ),
    [],
  );
});

const packageOf = (name: string, source: string): Files => ({
  [`node_modules/${name}/package.json`]: toJson({ name, main: "index.js" }),
  [`node_modules/${name}/index.js`]: source,
});

/** @hime5 vpa-textlint.test.text-checks.cases */
const CASES = lines(
  'const { name } = require("./package.json");',
  'const settings = ["absent", "on", "off", "options"];',
  "const defaults = { on: true, off: false, options: { max: 2 } };",
  "const rules = {};",
  "const rulesConfig = {};",
  "for (const given of settings) {",
  "  for (const byDefault of settings) {",
  '    const key = given + "-over-" + byDefault;',
  "    rules[key] = (context, options) => ({",
  "      [context.Syntax.Document](node) {",
  '        context.report(node, new context.RuleError([name, key, options.max].join(" ")));',
  "      },",
  "    });",
  "    if (byDefault in defaults) rulesConfig[key] = defaults[byDefault];",
  "  }",
  "}",
  "module.exports = { rules, rulesConfig };",
);

/** @hime5 vpa-textlint.test.text-checks.defaults */
const DEFAULTS = ["absent", "on", "off", "options"];

/** @hime5 vpa-textlint.test.text-checks.given */
const GIVEN = pipe(
  Rec.toEntries({ on: true, off: false, options: { max: 1 } }),
  Arr.flatMap(([given, value]) =>
    pipe(
      DEFAULTS,
      Arr.map((byDefault) => Tuple.make(`${given}-over-${byDefault}`, value)),
    ),
  ),
  Rec.fromEntries,
);

/** @hime5 vpa-textlint.test.text-checks.turned-on */
const TURNED_ON = "on-over-off ";

const optionsIn = (options: unknown): string => {
  if (Predicate.hasProperty(options, "max")) {
    return String(options.max);
  }
  return "";
};

const isInPreset = (rule: LoadedRule): rule is RuleInPreset => rule.type === "RuleInPreset";

const composedByTextlint = (
  root: string,
): Effect.Effect<readonly string[], never, FixtureServices> =>
  Effect.gen(function* composed() {
    const path = yield* Path.Path;
    const loaded = yield* Effect.promise(() =>
      loadPackagesFromRawConfig({
        rawConfig: { rules: { "preset-package": GIVEN } },
        node_moduleDir: path.join(root, "node_modules"),
      }),
    );
    if (!loaded.ok) {
      return yield* Effect.die(loaded.error);
    }
    return pipe(
      loaded.config.rules,
      Arr.filter(isInPreset),
      Arr.filter(({ options }) => options !== false),
      Arr.map(({ ruleKey, options }) => `${ruleKey} ${optionsIn(options)}`),
    );
  });

/** @hime5 vpa-textlint.test.text-checks.composes-like-textlint */
const composesLikeTextlint = Effect.gen(function* composesLikeTextlint() {
  const root = yield* projectWith("", {
    ...packageOf("textlint-rule-preset-package", CASES),
    ...packageOf("textlint-rule-preset-module", CASES),
    ".gitignore": "node_modules\n",
    "guide.md": DIRTY,
    "vite.config.ts": lines(
      'import preset from "textlint-rule-preset-module";',
      `const given = ${toJson(GIVEN)};`,
      "export default { textlint: {",
      '  presets: { "preset-module": preset },',
      '  rules: { "preset-package": given, "preset-module": given },',
      "} };",
    ),
  });
  const { findings } = yield* checked(root);
  const theirs = yield* composedByTextlint(root);
  const expected = Arr.cartesianWith(
    ["textlint-rule-preset-module", "textlint-rule-preset-package"],
    [TURNED_ON, ...theirs],
    (preset, rule) => `${preset} ${rule}`,
  );
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ message }) => message),
      sorted,
    ),
    sorted(expected),
  );
});

/** @hime5 vpa-textlint.test.text-checks.shared-rule */
const SHARED_RULE = lines(
  "module.exports = (context) => ({",
  "  [context.Syntax.Document](node) {",
  '    context.report(node, new context.RuleError("shared"));',
  "  },",
  "});",
);

/** @hime5 vpa-textlint.test.text-checks.sharing-preset */
const SHARING_PRESET = lines(
  'module.exports = { rules: { shared: require("shared") }, rulesConfig: { shared: true } };',
);

/** @hime5 vpa-textlint.test.text-checks.typescript-rule */
const TYPESCRIPT_RULE = lines(
  'import type { TextlintRuleModule } from "@textlint/types";',
  "",
  "const rule: TextlintRuleModule = (context) => ({",
  "  [context.Syntax.Document](node): void {",
  "    const told = [context.getConfigBaseDir(), context.getFilePath()];",
  '    context.report(node, new context.RuleError(told.join(" ")));',
  "  },",
  "});",
  "",
  "export default rule;",
);

/** @hime5 vpa-textlint.test.text-checks.runs-packages */
const runsPackages = Effect.gen(function* runsPackages() {
  const path = yield* Path.Path;
  const root = yield* projectWith(
    'rules: { "preset-first": { shared: false }, "preset-second": true, typed: true }',
    {
      ...packageOf("shared", SHARED_RULE),
      ...packageOf("textlint-rule-preset-first", SHARING_PRESET),
      ...packageOf("textlint-rule-preset-second", SHARING_PRESET),
      "node_modules/textlint-rule-typed/package.json": toJson({
        name: "textlint-rule-typed",
        type: "module",
        main: "./src/index.ts",
      }),
      "node_modules/textlint-rule-typed/src/index.ts": TYPESCRIPT_RULE,
      "guide.md": DIRTY,
    },
  );
  const { findings } = yield* checked(root);
  const told = pipe(
    findings,
    Arr.map(({ rule, message }) => `${rule}: ${message}`),
    sorted,
  );
  deepStrictEqual(told, ["second/shared: shared", `typed: ${root} ${path.join(root, "guide.md")}`]);
});

/** @hime5 vpa-textlint.test.text-checks.reports-unused-directives */
const reportsUnusedDirectives = Effect.gen(function* reportsUnusedDirectives() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const settings = "rules: { one: true }, filters: { comments: true }";
  const root = yield* projectWith(settings, {
    "other.md": "<!-- textlint-disable two/bar -->\n\nfoo\n",
    "unused.md": "\uFEFFFirst\r\n\r\n<!-- textlint-disable one/foo -->\r\n\r\nNothing.\r\n",
    "used.md": "<!-- textlint-disable one/foo -->\n\nfoo\n",
  });
  const quiet = yield* checked(root);
  const reporting = configWith(`${settings}, reportUnusedDirectives: true`);
  yield* fs.writeFileString(path.join(root, "vite.config.ts"), reporting);
  const reported = yield* checked(root);
  deepStrictEqual(pipe([quiet, reported], Arr.map(placesOf)), [
    ["one/foo other.md:3:1"],
    ["one/foo other.md:3:1", "unused-directive other.md:1:1", "unused-directive unused.md:3:1"],
  ]);
});

/** @hime5 vpa-textlint.test.text-checks.as-written */
const AS_WRITTEN = new TextDecoder("utf-8", { ignoreBOM: true });

/** @hime5 vpa-textlint.test.text-checks.fixes-in-place */
const fixesInPlace = Effect.gen(function* fixesInPlace() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* projectWith("rules: { one: true }", {
    "guide.md": "\uFEFFfoo 😀 foo\r\n\r\n日本語 foo\r\n",
  });
  const { findings } = yield* fixTool(textlint(), root);
  const fixed = yield* fs.readFile(path.join(root, "guide.md"));
  deepStrictEqual(findings, []);
  deepStrictEqual(AS_WRITTEN.decode(fixed), "\uFEFFgood 😀 good\r\n\r\n日本語 good\r\n");
});

layer(nodeLayer)("textlintCheck", (it) => {
  it.effect("lints every Markdown file that Git lists, whatever its name", () => lintsEveryName);

  it.effect("lints the Markdown that the given paths lead to", () => lintsTheGivenFiles);

  it.effect("names every given path that leads to no file to lint", () => refusesOtherPaths);

  it.effect("refuses the settings that textlint reads by itself", () => refusesOwnFiles);

  it.effect("reports a file that no rule could read", () => reportsUnreadFiles);

  it.effect(
    "fails on settings that cannot take effect and says which",
    () => refusesWhatCannotTakeEffect,
  );

  it.effect(
    "gives the rules of a preset the options that textlint gives them, and turns on what true names",
    () => composesLikeTextlint,
  );

  it.effect(
    "runs a rule that another preset has off, and rules in TypeScript that ask where they are",
    () => runsPackages,
  );

  it.effect("reports a comment that hides nothing when asked", () => reportsUnusedDirectives);

  it.effect("fixes a text at the right place, whatever is written before it", () => fixesInPlace);
});
