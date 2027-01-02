import { fileURLToPath } from "node:url";

import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer, vi } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Order,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import { fallowCheck } from "./fallow-check.ts";
import { analyzedFiles } from "./fallow-files.ts";

type Outcome = Effect.Success<ReturnType<typeof fallowCheck>>;

type Finding = Outcome["findings"][number];

type Failure = Effect.Error<ReturnType<typeof fallowCheck>>;

type Settings = Parameters<typeof fallowCheck>[0]["settings"];

/** @hime5 vpa-fallow.test.fallow-check.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-fallow.test.fallow-check.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 vpa-fallow.test.fallow-check.launcher */
const LAUNCHER = "node_modules/fallow/bin/fallow";

/** @hime5 vpa-fallow.test.fallow-check.real-fallow */
const REAL_FALLOW: Files = {
  [LAUNCHER]: `require(${toJson(fileURLToPath(new URL(`../../${LAUNCHER}`, import.meta.url)))});\n`,
  ".gitignore": "node_modules\n.fallow\n",
};

/** @hime5 vpa-fallow.test.fallow-check.manifest */
const MANIFEST = { name: "fixture", type: "module", main: "src/index.ts" };

/** @hime5 vpa-fallow.test.fallow-check.clean-project */
const CLEAN_PROJECT: Files = {
  ...REAL_FALLOW,
  "package.json": toJson(MANIFEST),
  "src/index.ts": "export const used = 1;\n",
};

const directoryWith = Effect.fn(function* directoryWith(files: Files) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-fallow-test-" });
  yield* Effect.forEach(
    Rec.toEntries(files),
    ([file, source]) => {
      const target = path.join(root, file);
      return fs
        .makeDirectory(path.dirname(target), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(target, source)));
    },
    { concurrency: 1 },
  );
  yield* spawner.exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
  yield* spawner.exitCode(ChildProcess.make("git", ["add", "-A"], { cwd: root }));
  return root;
}, Effect.orDie);

const checked = (
  root: string,
  settings: Settings = {},
  given: readonly string[] = [],
): Effect.Effect<Outcome, Failure, FixtureServices> =>
  fallowCheck({ key: "fallow", root, configFiles: [], settings, arguments: given });

const placesOf = ({ findings }: Outcome): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ rule, file }) => `${rule} ${file}`),
    Arr.sortWith((text) => text, Order.String),
  );

/** @hime5 vpa-fallow.test.fallow-check.no-files */
const NO_FILES = 0;

const totalOf = (name: string): string =>
  Arr.join(
    [
      `export const ${name} = (prices: number[], rates: number[]): number => {`,
      "  let total = 0;",
      "  for (const [index, price] of prices.entries()) {",
      "    const rate = rates[index] ?? 1;",
      "    const taxed = price * rate + Math.max(price, rate);",
      "    total += Math.round(taxed * 100) / 100;",
      "    total -= Math.min(price, rate) * 2;",
      "    total += Math.abs(taxed - price) + Math.sqrt(rate);",
      "  }",
      "  return total;",
      "};",
      "",
    ],
    "\n",
  );

/** @hime5 vpa-fallow.test.fallow-check.broken-project */
const BROKEN_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "src/index.ts": Arr.join(
    ['export * from "./cart.ts";', 'export * from "./order.ts";', 'import "./cut.ts";', ""],
    "\n",
  ),
  "src/cart.ts": totalOf("cart"),
  "src/order.ts": totalOf("order"),
  "src/[id]/孤児 50%.ts": "export const orphan = 2;\n",
  "src/cut.ts": "export const = 3;\n",
  "src/build/hidden.ts": "export const hidden = 4;\n",
};

/** @hime5 vpa-fallow.test.fallow-check.outside-plugin */
const OUTSIDE_PLUGIN = { plugins: ["../no-plugin"] };

/** @hime5 vpa-fallow.test.fallow-check.reports-each-once */
const reportsEachOnce = Effect.gen(function* reportsEachOnce() {
  const root = yield* directoryWith(BROKEN_PROJECT);
  const outcome = yield* checked(root, OUTSIDE_PLUGIN);
  deepStrictEqual(placesOf(outcome), [
    "excluded-by-default-ignore src/build",
    "fallow/code-duplication src/cart.ts",
    "fallow/code-duplication src/order.ts",
    "fallow/unused-file src/[id]/孤児 50%.ts",
    "source-parse-degraded src/cut.ts",
    "warning .",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.given */
const GIVEN = ["src/cart.ts"];

/** @hime5 vpa-fallow.test.fallow-check.reports-given-files */
const reportsGivenFiles = Effect.gen(function* reportsGivenFiles() {
  const root = yield* directoryWith(BROKEN_PROJECT);
  const outcome = yield* checked(root, OUTSIDE_PLUGIN, GIVEN);
  deepStrictEqual(placesOf(outcome), [
    "excluded-by-default-ignore src/build",
    "fallow/code-duplication src/cart.ts",
    "source-parse-degraded src/cut.ts",
    "warning .",
  ]);
  deepStrictEqual(outcome.files, GIVEN.length);
});

/** @hime5 vpa-fallow.test.fallow-check.cyclic-project */
const CYCLIC_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "src/index.ts": 'import { early } from "./early.ts";\n\nexport const used = early;\n',
  "src/early.ts": 'import { middle } from "./middle.ts";\n\nexport const early = () => middle;\n',
  "src/middle.ts": 'import { late } from "./late.ts";\n\nexport const middle = () => late;\n',
  "src/late.ts": 'import { early } from "./early.ts";\n\nexport const late = () => early;\n',
};

/** @hime5 vpa-fallow.test.fallow-check.reports-cycles */
const reportsCycles = Effect.gen(function* reportsCycles() {
  const root = yield* directoryWith(CYCLIC_PROJECT);
  const outcomes = yield* Effect.forEach(
    [[], ["src/early.ts"], ["src/middle.ts"], ["src/late.ts"], ["src/index.ts"]],
    (given) => checked(root, {}, given),
    { concurrency: "unbounded" },
  );
  const cycle = ["fallow/circular-dependency src/early.ts"];
  deepStrictEqual(pipe(outcomes, Arr.map(placesOf)), [cycle, cycle, cycle, cycle, []]);
});

/** @hime5 vpa-fallow.test.fallow-check.reports-suppressions */
const reportsSuppressions = Effect.gen(function* reportsSuppressions() {
  const root = yield* directoryWith({
    ...CLEAN_PROJECT,
    "src/orphan.ts": "// fallow-ignore-file\nexport const orphan = 1;\n",
    "src/[x] spare.test.ts":
      "\n// fallow-ignore-next-line unused-export -- kept\nexport const spare = 1;\n",
  });
  const settings = { production: true };
  const outcomes = yield* Effect.forEach(
    [[], ["src/orphan.ts"]],
    (given) => checked(root, settings, given),
    { concurrency: "unbounded" },
  );
  const [every = [], given = []] = pipe(
    outcomes,
    Arr.map(({ findings }) =>
      pipe(
        findings,
        Arr.filter(({ rule }) => rule === "suppression-comment"),
      ),
    ),
  );
  const advice = "Remove the comment and fix what fallow reports.";
  const orphan: Finding = {
    rule: "suppression-comment",
    file: "src/orphan.ts",
    line: 1,
    message: `A fallow-ignore comment hides results. ${advice}`,
  };
  deepStrictEqual(every, [
    {
      rule: "suppression-comment",
      file: "src/[x] spare.test.ts",
      line: 2,
      message: `A fallow-ignore comment hides results of unused-export. ${advice}`,
    },
    orphan,
  ]);
  deepStrictEqual(given, [orphan]);
});

/** @hime5 vpa-fallow.test.fallow-check.unused-packages */
const UNUSED_PACKAGES: Files = {
  ...CLEAN_PROJECT,
  "package.json": toJson({ ...MANIFEST, dependencies: { "left-pad": "1.0.0" } }),
  "pnpm-workspace.yaml": "packages:\n  - apps/*\ncatalog:\n  left-pad: 1.0.0\n",
  "apps/web/package.json": toJson({ name: "web", dependencies: { "right-pad": "1.0.0" } }),
};

/** @hime5 vpa-fallow.test.fallow-check.reports-packages */
const reportsPackages = Effect.gen(function* reportsPackages() {
  const root = yield* directoryWith(UNUSED_PACKAGES);
  const settings = { rules: { "unused-catalog-entry": "error" } };
  const outcomes = yield* Effect.forEach(
    ["package.json", "apps", "pnpm-workspace.yaml", "."],
    (given) => checked(root, settings, [given]),
    { concurrency: "unbounded" },
  );
  deepStrictEqual(pipe(outcomes, Arr.map(placesOf)), [
    ["fallow/unused-dependency package.json"],
    ["fallow/unused-dependency apps/web/package.json"],
    ["fallow/unused-catalog-entry pnpm-workspace.yaml"],
    [
      "fallow/unused-catalog-entry pnpm-workspace.yaml",
      "fallow/unused-dependency apps/web/package.json",
      "fallow/unused-dependency package.json",
    ],
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.refuses-other-paths */
const refusesOtherPaths = Effect.gen(function* refusesOtherPaths() {
  const root = yield* directoryWith(BROKEN_PROJECT);
  const given = ["src/cart.ts", "src/none.ts", "src/build", ".gitignore"];
  const { message } = yield* Effect.flip(checked(root, {}, given));
  deepStrictEqual(Str.split(message, "\n"), [
    "渡したパスに検査するファイルが無い",
    "  src/none.ts に当たるファイルが Git の一覧に無い",
    "  src/build は fallow の対象ではない",
    "  .gitignore は fallow の対象ではない",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.unhealthy-project */
const UNHEALTHY_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "src/index.ts":
    'import "./look.css";\n\nexport const used = (value: number): number => (value > 1 ? 1 : value);\n',
  "src/look.css": ".spin { animation: gone 1s; }\n",
};

/** @hime5 vpa-fallow.test.fallow-check.strict */
const STRICT = {
  health: { maxCyclomatic: 1 },
  rules: { "coverage-gaps": "error", "css-broken-reference": "error" },
};

/** @hime5 vpa-fallow.test.fallow-check.reports-health */
const reportsHealth = Effect.gen(function* reportsHealth() {
  const root = yield* directoryWith(UNHEALTHY_PROJECT);
  const { strict, plain } = yield* Effect.all(
    { strict: checked(root, STRICT), plain: checked(root) },
    { concurrency: "unbounded" },
  );
  deepStrictEqual(placesOf(strict), [
    "fallow/css-broken-reference src/look.css",
    "fallow/high-cyclomatic-complexity src/index.ts",
    "fallow/untested-export src/index.ts",
    "fallow/untested-file src/index.ts",
  ]);
  deepStrictEqual(placesOf(plain), []);
});

/** @hime5 vpa-fallow.test.fallow-check.styled-project */
const STYLED_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "index.html": '<main class="shell"></main>\n',
  "src/index.ts": Arr.join(
    [
      'import { html } from "effect/ui/html";',
      'import "./look.css";',
      'import { badge } from "./badge.ts";',
      'import { card } from "./card.ts";',
      'import { label } from "./label.ts";',
      "",
      'const drawn = (name: string) => html.span.class("drawing", name)();',
      'export const used = (tag: string) => [html.p.class(`widest`, tag)(), drawn("dropping"), badge, card, label];',
      "",
    ],
    "\n",
  ),
  "src/label.ts": 'export const label = "plainly";\n',
  "src/tags.ts": 'import { tags } from "effect/ui/html";\n\nexport const html = tags;\n',
  "src/badge.ts": Arr.join(
    [
      'import { html } from "./tags.ts";',
      "",
      'const ringed = (name: string) => html.span?.class("badge", name);',
      'export const badge = ringed("circled");',
      "",
    ],
    "\n",
  ),
  "src/card.ts": 'export const card = { tag: "p", className: "framed" };\n',
  "src/find.ts": Arr.join(
    [
      'export const find = (root: ParentNode) => [root.querySelector(".class-list"), root.closest("plainly")];',
      'export const columnsOf = (className: string) => ({ [className]: "nowhere" });',
      "",
    ],
    "\n",
  ),
  "src/look.test.ts": 'import { html } from "effect/ui/html";\n\nhtml.p.class("tested")();\n',
  "src/look.css": pipe(
    [
      "shell",
      "drawing",
      "dropping",
      "widest",
      "badge",
      "circled",
      "framed",
      "plainly",
      "tested",
      "nowhere",
    ],
    Arr.map((name) => `.${name} { color: red; }\n`),
    Arr.join(""),
  ),
};

/** @hime5 vpa-fallow.test.fallow-check.reports-unwritten-classes */
const reportsUnwrittenClasses = Effect.gen(function* reportsUnwrittenClasses() {
  const root = yield* directoryWith(STYLED_PROJECT);
  const { findings } = yield* checked(root, { rules: { "css-dead-surface": "error" } });
  const messages = pipe(
    findings,
    Arr.filter(({ rule }) => rule === "fallow/css-dead-surface"),
    Arr.map(({ message }) => message),
  );
  deepStrictEqual(messages, [
    "[css-dead-surface] unreferenced-css-class: `plainly`",
    "[css-dead-surface] unreferenced-css-class: `tested`",
    "[css-dead-surface] unreferenced-css-class: `nowhere`",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.miscounted-styles */
const MISCOUNTED_STYLES: readonly string[] = [
  "a > b > c { color: red; }",
  "a:has(> b) { color: green; }",
  ":where(h1, h2, h3, h4) { color: blue; }",
];

/** @hime5 vpa-fallow.test.fallow-check.complex-styles */
const COMPLEX_STYLES: readonly string[] = [
  "#shell { color: black; }",
  "p { color: white !important; }",
  "a { & b { & c { & d { color: gray; } } } }",
];

const styledWith = (styles: readonly string[]): Files => ({
  ...CLEAN_PROJECT,
  "src/index.ts": 'import "./look.css";\n\nexport const used = 1;\n',
  "src/look.css": pipe(
    styles,
    Arr.map((style) => `${style}\n`),
    Arr.join(""),
  ),
});

/** @hime5 vpa-fallow.test.fallow-check.ignores-counted-selectors */
const ignoresCountedSelectors = Effect.gen(function* ignoresCountedSelectors() {
  const settings: Settings = { rules: { "css-selector-complexity": "error" } };
  const miscounted = yield* directoryWith(styledWith(MISCOUNTED_STYLES));
  const complex = yield* directoryWith(styledWith([...MISCOUNTED_STYLES, ...COMPLEX_STYLES]));
  const passed = yield* checked(miscounted, settings);
  const { findings } = yield* checked(complex, settings);
  deepStrictEqual(passed.findings, []);
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ message }) => message),
    ),
    [
      "[css-selector-complexity] high-specificity: `specificity 1-0-0`",
      "[css-selector-complexity] important-density: `1 !important declaration across 1 declaration`",
      "[css-selector-complexity] deep-nesting: `nesting depth 3`",
    ],
  );
});

/** @hime5 vpa-fallow.test.fallow-check.passes-when-clean */
const passesWhenClean = Effect.gen(function* passesWhenClean() {
  const root = yield* directoryWith(CLEAN_PROJECT);
  const { findings, files } = yield* checked(root);
  deepStrictEqual({ findings, isEmpty: files === NO_FILES }, { findings: [], isEmpty: false });
});

/** @hime5 vpa-fallow.test.fallow-check.counts-no-files */
const countsNoFiles = Effect.gen(function* countsNoFiles() {
  const root = yield* directoryWith(CLEAN_PROJECT);
  const { files } = yield* checked(root, { ignorePatterns: ["**"] });
  deepStrictEqual(files, NO_FILES);
});

/** @hime5 vpa-fallow.test.fallow-check.reports-missing-fallow */
const reportsMissingFallow = Effect.gen(function* reportsMissingFallow() {
  const root = yield* directoryWith({ "src/index.ts": "export const used = 1;\n" });
  const { findings } = yield* checked(root);
  deepStrictEqual(findings, [
    {
      rule: "not-installed",
      file: "package.json",
      message:
        "fallow is not installed beside vite.config.ts. Add fallow to the devDependencies there and run vp install.",
    },
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.full-project */
const FULL_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "package.json": toJson({
    ...MANIFEST,
    dependencies: { "left-pad": "1.0.0", "@acme/pad": "1.0.0" },
  }),
  "src/index.ts": 'import "./one.ts";\n\nexport const used = 1;\n',
  "src/one.ts": 'import { two } from "./two.ts";\n\nexport const one = (): number => two(1);\n',
  "src/two.ts": Arr.join(
    [
      'import { one } from "./one.ts";',
      "",
      "export const two = (value: number): number => (value > 1 ? one() : value);",
      "export const three = 3;",
      "",
    ],
    "\n",
  ),
  "src/alone.ts": "export const alone = 1;\n",
  "src/orphan.ts": "export const orphan = 1;\n",
  "src/spare.ts": "export const spare = 1;\n",
  "old/a.ts": "export const old = 1;\n",
};

/** @hime5 vpa-fallow.test.fallow-check.busy-settings */
const BUSY_SETTINGS: Settings = {
  entry: ["src/alone.ts"],
  ignoreDependencies: ["left-pad", "@acme/*"],
  ignorePatterns: ["old/**"],
  ignoreExports: [{ file: "src/two.ts", exports: ["three"] }],
  ignoreFindings: ["src/orphan.ts"],
  circularDependencies: { allow: [["src/one.ts", "src/two.ts"]] },
  duplication: { ignore: ["src/two.ts"] },
  health: {
    maxCyclomatic: 1,
    ignore: ["src/one.ts"],
    thresholdOverrides: [{ files: ["src/two.ts"], maxCyclomatic: 5 }],
  },
  overrides: [{ files: ["src/spare.ts"], rules: { "unused-file": "off" } }],
};

/** @hime5 vpa-fallow.test.fallow-check.idle-settings */
const IDLE_SETTINGS: Settings = {
  entry: ["src/index.ts"],
  ignoreDependencies: ["react", "@none/*"],
  ignorePatterns: ["gone/**"],
  ignoreExports: [
    { file: "gone/*.ts", exports: ["*"] },
    { file: "src/two.ts", exports: ["four"] },
  ],
  ignoreFindings: ["gone/**"],
  circularDependencies: { allow: [["src/one.ts", "src/alone.ts"]] },
  duplication: { ignore: ["gone/**"] },
  health: {
    ignore: ["gone/**"],
    thresholdOverrides: [{ files: ["src/two.ts"], maxCyclomatic: 50 }],
  },
  overrides: [
    { files: ["gone/**"], rules: { "unused-export": "off" } },
    { files: ["src/two.ts"], rules: { "untested-file": "error" } },
  ],
};

const isAtSettings = ({ file }: Finding): boolean => file === "vite.config.ts";

const saidIn = Effect.fn(function* saidIn(
  files: Files,
  settings: Settings,
  given: readonly string[] = [],
) {
  const root = yield* directoryWith(files);
  const { findings } = yield* checked(root, settings, given);
  return pipe(
    findings,
    Arr.filter((finding) => isAtSettings(finding) || finding.rule === "warning"),
    Arr.map(({ rule, message }) => `${rule}: ${message}`),
    Arr.join("\n"),
  );
}, Effect.orDie);

const namedBy =
  (names: readonly string[]) =>
  (said: string): readonly string[] =>
    pipe(
      names,
      Arr.filter((name) => Str.includes(name)(said)),
    );

/** @hime5 vpa-fallow.test.fallow-check.leaves-busy-settings */
const leavesBusySettings = Effect.gen(function* leavesBusySettings() {
  const root = yield* directoryWith(FULL_PROJECT);
  const outcome = yield* checked(root, BUSY_SETTINGS);
  deepStrictEqual(placesOf(outcome), []);
});

/** @hime5 vpa-fallow.test.fallow-check.reports-idle-settings */
const reportsIdleSettings = Effect.gen(function* reportsIdleSettings() {
  const root = yield* directoryWith(FULL_PROJECT);
  const { findings } = yield* checked(root, IDLE_SETTINGS);
  const idle = pipe(findings, Arr.filter(isAtSettings));
  deepStrictEqual(placesOf({ findings: idle }), [
    "circular-dependencies-allow-unmatched vite.config.ts",
    "duplication-ignore-unmatched vite.config.ts",
    "entry-pattern-redundant vite.config.ts",
    "health-ignore-unmatched vite.config.ts",
    "ignore-dependencies-entry-redundant vite.config.ts",
    "ignore-dependencies-glob-unmatched vite.config.ts",
    "ignore-exports-file-unmatched vite.config.ts",
    "ignore-exports-name-unmatched vite.config.ts",
    "ignore-findings-pattern-unmatched vite.config.ts",
    "ignore-patterns-entry-redundant vite.config.ts",
    "override-files-unmatched vite.config.ts",
    "override-rule-ineffective vite.config.ts",
    "stale-threshold-override vite.config.ts",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.built-project */
const BUILT_PROJECT: Files = {
  ...CLEAN_PROJECT,
  ".gitignore": "node_modules\n.fallow\ngen\n",
  "gen/a.ts": "export const made = 1;\n",
};

/** @hime5 vpa-fallow.test.fallow-check.built-settings */
const BUILT_SETTINGS: Settings = {
  ignorePatterns: ["gen/**"],
  health: { thresholdOverrides: [{ files: ["gen/a.ts"], maxCrap: 90 }] },
};

/** @hime5 vpa-fallow.test.fallow-check.names-the-entry */
const namesTheEntry = Effect.gen(function* namesTheEntry() {
  const said = yield* saidIn(BUILT_PROJECT, BUILT_SETTINGS, ["src/index.ts"]);
  const wanted = [
    "ignore-patterns-entry-redundant: ignorePatterns entry 'gen/**'",
    'stale-threshold-override: health.thresholdOverrides entry {"files":["gen/a.ts"],"maxCrap":90}',
    "It has to go from where it is written: the fallow key of vite.config.ts, or the package that adds it to this key.",
    "An entry for files that only a build makes has to go as well",
  ];
  deepStrictEqual(namedBy(wanted)(said), wanted);
});

/** @hime5 vpa-fallow.test.fallow-check.page */
const PAGE = "apps/web/app/page.tsx";

/** @hime5 vpa-fallow.test.fallow-check.next-project */
const NEXT_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "package.json": toJson({
    ...MANIFEST,
    private: true,
    workspaces: ["apps/*"],
    devDependencies: { next: "16.0.0" },
  }),
  "apps/web/package.json": toJson({ name: "web", private: true, scripts: { dev: "next dev" } }),
  [PAGE]: 'export default (): string => "page";\n',
};

/** @hime5 vpa-fallow.test.fallow-check.tested-project */
const TESTED_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "package.json": toJson({ ...MANIFEST, scripts: { test: "node --test test/a.test.ts" } }),
  "tsconfig.json": toJson({ compilerOptions: { strict: true, experimentalDecorators: true } }),
  "src/helper.ts": "export const helper = (): number => 1;\n",
  "test/fake.ts": Arr.join(
    [
      "const Inject = (): PropertyDecorator => () => {};",
      "",
      "export class Fake {",
      "  public visitNode(): void {}",
      "  @Inject() public thing = 1;",
      "}",
      "",
    ],
    "\n",
  ),
  "test/a.test.ts": Arr.join(
    [
      'import { helper } from "../src/helper.ts";',
      'import { Fake } from "./fake.ts";',
      "",
      "const fake = new Fake();",
      "console.log(helper(), fake);",
      "",
    ],
    "\n",
  ),
};

/** @hime5 vpa-fallow.test.fallow-check.asks-each-run */
const asksEachRun = Effect.gen(function* asksEachRun() {
  const said = yield* Effect.all(
    [
      saidIn(NEXT_PROJECT, { production: true, entry: [PAGE, "src/index.ts"] }),
      saidIn(NEXT_PROJECT, { production: { health: true }, entry: [PAGE, "src/index.ts"] }),
      saidIn(TESTED_PROJECT, { production: true, ignoreFindings: ["src/helper.ts", "gone.ts"] }),
    ],
    { concurrency: "unbounded" },
  );
  const named = namedBy([PAGE, "src/index.ts", "src/helper.ts", "gone.ts"]);
  deepStrictEqual(pipe(said, Arr.map(named)), [["src/index.ts"], ["src/index.ts"], ["gone.ts"]]);
});

/** @hime5 vpa-fallow.test.fallow-check.class-settings */
const CLASS_SETTINGS: Settings = {
  production: true,
  usedClassMembers: ["visit*", "leave*"],
  ignoreDecorators: ["Inject", "Gone"],
};

/** @hime5 vpa-fallow.test.fallow-check.looks-at-every-file */
const looksAtEveryFile = Effect.gen(function* looksAtEveryFile() {
  const said = yield* saidIn(TESTED_PROJECT, CLASS_SETTINGS);
  deepStrictEqual(namedBy(["'visit*'", "'leave*'", "'Inject'", "'Gone'"])(said), [
    "'leave*'",
    "'Gone'",
  ]);
});

const script = (lines: readonly string[]): string =>
  Arr.join(['const fs = require("node:fs");', ...lines, ""], "\n");

/** @hime5 vpa-fallow.test.fallow-check.printed */
interface Printed {
  readonly code: number;
  readonly sarif: string;
  readonly report: string;
}

/** @hime5 vpa-fallow.test.fallow-check.nothing-found */
const NOTHING_FOUND: Printed = {
  code: 0,
  sarif: toJson({ runs: [], files: [] }),
  report: toJson({ gate_outcomes: {} }),
};

const standIn = (security: Partial<Printed>): Files => ({
  [LAUNCHER]: script([
    `const nothing = ${toJson(NOTHING_FOUND)};`,
    `const broken = { security: ${toJson(security)} }[process.argv[2]];`,
    "const { code, sarif, report } = { ...nothing, ...broken };",
    "fs.writeFileSync(process.argv.at(-1), report);",
    "process.stdout.write(sarif);",
    'console.error("fallow said why");',
    "process.exitCode = code;",
  ]),
});

const failureOf = Effect.fn(function* failureOf(
  files: Files,
  settings: Settings = {},
): Effect.fn.Return<string, never, FixtureServices> {
  const root = yield* directoryWith(files);
  return yield* checked(root, settings).pipe(
    Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "passed" }),
  );
});

/** @hime5 vpa-fallow.test.fallow-check.tells-why-refused */
const tellsWhyRefused = Effect.gen(function* tellsWhyRefused() {
  const message = yield* failureOf(CLEAN_PROJECT, { unusedFiles: true });
  assertTrue(Str.includes("unknown field `unusedFiles`")(message));
  assertTrue(Str.includes("the fallow key of vite.config.ts")(message));
});

/** @hime5 vpa-fallow.test.fallow-check.fails-without-a-report */
const failsWithoutAReport = Effect.gen(function* failsWithoutAReport() {
  const messages = yield* Effect.forEach(
    [{}, { code: 2 }, { sarif: "" }, { code: 1, report: "" }],
    (security) => failureOf(standIn(security)),
    { concurrency: "unbounded" },
  );
  deepStrictEqual(messages, [
    "passed",
    "fallow failed: fallow security exited with 2.\nfallow said why",
    "fallow failed: fallow security exited with 0.\nfallow said why",
    "fallow failed: fallow security exited with 1.\nfallow said why",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.fails-when-killed */
const failsWhenKilled = Effect.gen(function* failsWhenKilled() {
  const message = yield* failureOf({
    [LAUNCHER]: script(['process.kill(process.pid, "SIGKILL");']),
  });
  assertTrue(Str.includes("fallow")(message));
});

/** @hime5 vpa-fallow.test.fallow-check.talking-stand-in */
const TALKING_STAND_IN: Files = {
  [LAUNCHER]: script([
    "fs.readFileSync(0);",
    'const told = ["FALLOW_PRODUCTION", "VPA_FALLOW_TEST"].filter((name) => name in process.env);',
    'console.error("loading ".repeat(200000));',
    'console.error("0.1s WARN given " + told.join(" and "));',
    "fs.writeFileSync(process.argv.at(-1), JSON.stringify({ gate_outcomes: {} }));",
    "console.log(JSON.stringify({ runs: [], files: [] }));",
  ]),
};

/** @hime5 vpa-fallow.test.fallow-check.hands-on-the-environment */
const handsOnTheEnvironment = Effect.gen(function* handsOnTheEnvironment() {
  vi.stubEnv("FALLOW_PRODUCTION", "true");
  vi.stubEnv("VPA_FALLOW_TEST", "true");
  const root = yield* directoryWith(TALKING_STAND_IN);
  const { findings } = yield* checked(root);
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ message }) => message),
    ),
    ["given VPA_FALLOW_TEST"],
  );
}).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));

/** @hime5 vpa-fallow.test.fallow-check.hears-a-hidden-log */
const hearsAHiddenLog = Effect.gen(function* hearsAHiddenLog() {
  vi.stubEnv("RUST_LOG", "off");
  const root = yield* directoryWith(CLEAN_PROJECT);
  const outcome = yield* checked(root, OUTSIDE_PLUGIN);
  deepStrictEqual(placesOf(outcome), ["warning ."]);
}).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));

/** @hime5 vpa-fallow.test.fallow-check.time-to-answer */
const TIME_TO_ANSWER = "300 millis";

/** @hime5 vpa-fallow.test.fallow-check.others */
const OTHERS = 5;

/** @hime5 vpa-fallow.test.fallow-check.slow-stand-in */
const SLOW_STAND_IN: Files = {
  [LAUNCHER]: script([
    'const isStarted = (name) => name.endsWith(".started");',
    "const started = () => fs.readdirSync(__dirname).filter(isStarted).length;",
    'if (process.argv[2] === "security") {',
    `  setInterval(() => started() === ${String(OTHERS)} && process.exit(2), 10);`,
    "} else {",
    '  require("node:child_process").spawn(process.execPath, [__dirname + "/worker"]);',
    "}",
  ]),
  "node_modules/fallow/bin/worker": script([
    'const say = (word) => fs.writeFileSync(__filename + process.pid + word, "");',
    'say(".started");',
    "setTimeout(process.exit, 60000);",
    'setInterval(() => fs.existsSync(__dirname + "/question") && say(".alive"), 10);',
  ]),
};

/** @hime5 vpa-fallow.test.fallow-check.stops-the-others */
const stopsTheOthers = Effect.gen(function* stopsTheOthers() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* directoryWith(SLOW_STAND_IN);
  yield* checked(root).pipe(Effect.flip);
  const directory = path.join(root, path.dirname(LAUNCHER));
  yield* fs.writeFileString(path.join(directory, "question"), "");
  yield* TestClock.withLive(Effect.sleep(TIME_TO_ANSWER));
  const names = yield* fs.readDirectory(directory);
  const counts = {
    started: pipe(names, Arr.filter(Str.endsWith(".started")), Arr.length),
    alive: pipe(names, Arr.filter(Str.endsWith(".alive")), Arr.length),
  };
  deepStrictEqual(counts, { started: OTHERS, alive: 0 });
});

/** @hime5 vpa-fallow.test.fallow-check.odd-names */
const ODD_NAMES: Files = {
  "apps/web/package.json": toJson({ name: "web" }),
  "docs/guide.md": "# Guide\n",
  "src/100%.ts": "export const share = 1;\n",
  "src/[id]/a page.ts": "export const page = 1;\n",
  "src/build/left-out.ts": "export const built = 1;\n",
  "src/index.test.ts": "export const tested = 1;\n",
  "src/look.css": "a { color: red; }\n",
  "src/日本.ts": "export const place = 1;\n",
};

/** @hime5 vpa-fallow.test.fallow-check.listed-project */
const LISTED_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
  ...ODD_NAMES,
};

const analyzedIn = Effect.fn(function* analyzedIn(
  files: Files,
  settings: Settings,
): Effect.fn.Return<readonly string[], Failure, FixtureServices> {
  const path = yield* Path.Path;
  const root = yield* directoryWith(files);
  const found = yield* analyzedFiles({ root, launcher: path.join(root, LAUNCHER), settings });
  return pipe(
    found,
    Arr.sortWith((file) => file, Order.String),
  );
});

/** @hime5 vpa-fallow.test.fallow-check.names-as-git-does */
const namesAsGitDoes = Effect.gen(function* namesAsGitDoes() {
  const found = yield* analyzedIn(LISTED_PROJECT, {
    production: true,
    ignorePatterns: ["src/100%.ts"],
  });
  deepStrictEqual(found, [
    "apps/web/package.json",
    "package.json",
    "pnpm-workspace.yaml",
    "src/[id]/a page.ts",
    "src/index.test.ts",
    "src/index.ts",
    "src/look.css",
    "src/日本.ts",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.lists-nothing-when-refused */
const listsNothingWhenRefused = Effect.gen(function* listsNothingWhenRefused() {
  const { message } = yield* Effect.flip(analyzedIn(CLEAN_PROJECT, { unusedFiles: true }));
  assertTrue(Str.includes("exited with 2.")(message));
  assertTrue(Str.includes("unknown field `unusedFiles`")(message));
  assertTrue(Str.includes("the fallow key of vite.config.ts")(message));
});

layer(nodeLayer)("fallowCheck", (it) => {
  it.effect(
    "reports each result, each file and each setting that fallow left out once",
    () => reportsEachOnce,
  );

  it.effect("reports the results of the given files only", () => reportsGivenFiles);

  it.effect(
    "reports an import cycle once, for each of its files that is given",
    () => reportsCycles,
  );

  it.effect("reports every comment that hides a result of fallow", () => reportsSuppressions);

  it.effect("reports unused packages at the files that name them", () => reportsPackages);

  it.effect("names every given path that fallow does not analyze", () => refusesOtherPaths);

  it.effect(
    "reports complex code, code without tests and broken styles as the settings ask",
    () => reportsHealth,
  );

  it.effect("passes when fallow finds nothing", () => passesWhenClean);

  it.effect("counts no files when fallow analyzed no source", () => countsNoFiles);

  it.effect("reports a missing fallow as a finding", () => reportsMissingFallow);
});

layer(nodeLayer)("a setting of the fallow key", (it) => {
  it.effect("leaves alone each setting that has an effect", () => leavesBusySettings);

  it.effect("reports each setting without effect at the settings", () => reportsIdleSettings);

  it.effect("names the entry and where it has to go, also with given files", () => namesTheEntry);

  it.effect("leaves alone a setting that only one of the runs needs", () => asksEachRun);

  it.effect("judges settings for class members by the run over every file", () => looksAtEveryFile);
});

layer(nodeLayer)("a run of fallow", (it) => {
  it.effect("fails with the words of fallow when it refuses the settings", () => tellsWhyRefused);

  it.effect("fails when a run ends without a readable report", () => failsWithoutAReport);

  it.effect("fails when fallow is killed", () => failsWhenKilled);

  it.effect("leaves no process behind when one run fails", () => stopsTheOthers);

  it.effect(
    "gives fallow no input, reads a long log and hides the variables that change what it checks",
    () => handsOnTheEnvironment,
  );

  it.effect(
    "reports the warnings of fallow where the environment turns its log off",
    () => hearsAHiddenLog,
  );
});

layer(nodeLayer)("analyzedFiles", (it) => {
  it.effect(
    "names each file as Git does, with those that only one of the runs reads",
    () => namesAsGitDoes,
  );

  it.effect(
    "fails with the words of fallow when it refuses the settings",
    () => listsNothingWhenRefused,
  );
});

layer(nodeLayer)("fallowCheck on styles", (it) => {
  it.effect(
    "reports a CSS class only when no source that writes HTML with effect/ui/html names it",
    () => reportsUnwrittenClasses,
  );

  it.effect(
    "reports specificity, !important and nesting but not the number of selector parts",
    () => ignoresCountedSelectors,
  );
});
