import { fileURLToPath } from "node:url";

import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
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

type Outcome = Effect.Success<ReturnType<typeof fallowCheck>>;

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

/** @hime5 vpa-fallow.test.fallow-check.no-files */
const NO_FILES = 0;

/** @hime5 vpa-fallow.test.fallow-check.real-fallow */
const REAL_FALLOW: Files = {
  [LAUNCHER]: `require(${toJson(fileURLToPath(new URL(`../${LAUNCHER}`, import.meta.url)))});\n`,
  ".gitignore": "node_modules\n.fallow\n",
};

const script = (lines: readonly string[]): string =>
  Arr.join(['const fs = require("node:fs");', ...lines, ""], "\n");

/** @hime5 vpa-fallow.test.fallow-check.printed */
interface Printed {
  readonly code: string;
  readonly sarif: string;
  readonly report: string;
}

const standIn = ({ code, sarif, report }: Printed): Files => ({
  [LAUNCHER]: script([
    'fs.copyFileSync(__filename + ".report", process.argv.at(-1));',
    'process.stdout.write(fs.readFileSync(__filename + ".sarif"));',
    'console.error("fallow said why");',
    `process.exitCode = ${code};`,
  ]),
  [`${LAUNCHER}.report`]: report,
  [`${LAUNCHER}.sarif`]: sarif,
});

const directoryWith = (files: Files): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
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
  }).pipe(Effect.orDie);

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

/** @hime5 vpa-fallow.test.fallow-check.clean-project */
const CLEAN_PROJECT: Files = {
  ...REAL_FALLOW,
  "package.json": toJson({ name: "fixture", type: "module", main: "src/index.ts" }),
  "src/index.ts": "export const used = 1;\n",
};

/** @hime5 vpa-fallow.test.fallow-check.broken-project */
const BROKEN_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "src/index.ts": Arr.join(
    ['export * from "./cart.ts";', 'export * from "./order.ts";', 'import "./cut.ts";', ""],
    "\n",
  ),
  "src/cart.ts": totalOf("cart"),
  "src/order.ts": totalOf("order"),
  "src/[id]/orphan.ts": "export const orphan = 2;\n",
  "src/cut.ts": "export const = 3;\n",
  "src/build/hidden.ts": "export const hidden = 4;\n",
};

/** @hime5 vpa-fallow.test.fallow-check.outside-plugin */
const OUTSIDE_PLUGIN = { plugins: ["../no-plugin"] };

/** @hime5 vpa-fallow.test.fallow-check.left-out */
const LEFT_OUT = [
  "excluded-by-default-ignore src/build",
  "source-parse-degraded src/cut.ts",
  "warning .",
];

/** @hime5 vpa-fallow.test.fallow-check.reports-each-once */
const reportsEachOnce = Effect.gen(function* reportsEachOnce() {
  const root = yield* directoryWith(BROKEN_PROJECT);
  const outcome = yield* checked(root, OUTSIDE_PLUGIN);
  deepStrictEqual(placesOf(outcome), [
    "excluded-by-default-ignore src/build",
    "fallow/code-duplication src/cart.ts",
    "fallow/code-duplication src/order.ts",
    "fallow/unused-file src/[id]/orphan.ts",
    "source-parse-degraded src/cut.ts",
    "warning .",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-check.given */
const GIVEN = ["src/cart.ts"];

/** @hime5 vpa-fallow.test.fallow-check.reports-given-files */
const reportsGivenFiles = Effect.gen(function* reportsGivenFiles() {
  const root = yield* directoryWith(BROKEN_PROJECT);
  const { cart, none } = yield* Effect.all(
    {
      cart: checked(root, OUTSIDE_PLUGIN, GIVEN),
      none: checked(root, OUTSIDE_PLUGIN, ["src/none.ts"]),
    },
    { concurrency: "unbounded" },
  );
  deepStrictEqual(placesOf(cart), [
    "excluded-by-default-ignore src/build",
    "fallow/code-duplication src/cart.ts",
    "source-parse-degraded src/cut.ts",
    "warning .",
  ]);
  deepStrictEqual(cart.files, GIVEN.length);
  deepStrictEqual(placesOf(none), LEFT_OUT);
  deepStrictEqual(none.files, NO_FILES);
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

const failureOf = (
  files: Files,
  settings: Settings = {},
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* failed() {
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

/** @hime5 vpa-fallow.test.fallow-check.reports-missing-fallow */
const reportsMissingFallow = Effect.gen(function* reportsMissingFallow() {
  const root = yield* directoryWith({ "src/index.ts": "export const used = 1;\n" });
  const outcome = yield* checked(root);
  deepStrictEqual(placesOf(outcome), ["not-installed package.json"]);
});

/** @hime5 vpa-fallow.test.fallow-check.empty-sarif */
const EMPTY_SARIF = toJson({ runs: [] });

/** @hime5 vpa-fallow.test.fallow-check.empty-report */
const EMPTY_REPORT = toJson({ gate_outcomes: {} });

/** @hime5 vpa-fallow.test.fallow-check.fails-without-a-report */
const failsWithoutAReport = Effect.gen(function* failsWithoutAReport() {
  const messages = yield* Effect.forEach(
    [
      standIn({ code: "2", sarif: EMPTY_SARIF, report: EMPTY_REPORT }),
      standIn({ code: "0", sarif: "", report: EMPTY_REPORT }),
      standIn({ code: "1", sarif: EMPTY_SARIF, report: "" }),
    ],
    (files) => failureOf(files),
    { concurrency: "unbounded" },
  );
  const saysWhy = Str.endsWith("fallow said why");
  deepStrictEqual(pipe(messages, Arr.filter(saysWhy)), messages);
});

/** @hime5 vpa-fallow.test.fallow-check.fails-when-killed */
const failsWhenKilled = Effect.gen(function* failsWhenKilled() {
  const message = yield* failureOf({
    [LAUNCHER]: script(['process.kill(process.pid, "SIGKILL");']),
  });
  assertTrue(Str.includes("fallow")(message));
});

/** @hime5 vpa-fallow.test.fallow-check.time-to-answer */
const TIME_TO_ANSWER = "300 millis";

/** @hime5 vpa-fallow.test.fallow-check.others */
const OTHERS = 4;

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

layer(nodeLayer)("fallowCheck", (it) => {
  it.effect(
    "reports each result, each file and each setting that fallow left out once",
    () => reportsEachOnce,
  );

  it.effect("reports the results of the given files only", () => reportsGivenFiles);

  it.effect(
    "reports complex code, code without tests and broken styles as the settings ask",
    () => reportsHealth,
  );

  it.effect("passes when fallow finds nothing", () => passesWhenClean);

  it.effect("counts no files when fallow analyzed no source", () => countsNoFiles);

  it.effect("fails with the words of fallow when it refuses the settings", () => tellsWhyRefused);

  it.effect("fails when a run ends without a readable report", () => failsWithoutAReport);

  it.effect("fails when fallow is killed", () => failsWhenKilled);

  it.effect("leaves no process behind when one run fails", () => stopsTheOthers);

  it.effect("reports a missing fallow as a finding", () => reportsMissingFallow);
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
