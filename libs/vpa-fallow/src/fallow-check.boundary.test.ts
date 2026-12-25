import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect } from "effect";

import { CLEAN_PROJECT, checked, directoryWith, placesOf } from "./fallow-check.test.fixture.ts";
import type { Files } from "./fallow-check.test.fixture.ts";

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
  "src/[id]/orphan.ts": "export const orphan = 2;\n",
  "src/cut.ts": "export const = 3;\n",
  "src/build/hidden.ts": "export const hidden = 4;\n",
};

/** @hime5 vpa-fallow.test.fallow-check.misspelt-rule */
const MISSPELT_RULE = { rules: { "unused-filez": "error" } };

/** @hime5 vpa-fallow.test.fallow-check.left-out */
const LEFT_OUT = [
  "excluded-by-default-ignore src/build",
  "source-parse-degraded src/cut.ts",
  "warning .",
];

/** @hime5 vpa-fallow.test.fallow-check.reports-each-once */
const reportsEachOnce = Effect.gen(function* reportsEachOnce() {
  const root = yield* directoryWith(BROKEN_PROJECT);
  const outcome = yield* checked(root, MISSPELT_RULE);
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
      cart: checked(root, MISSPELT_RULE, GIVEN),
      none: checked(root, MISSPELT_RULE, ["src/none.ts"]),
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
  const outcome = yield* checked(root);
  deepStrictEqual(placesOf(outcome), ["not-installed package.json"]);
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

  it.effect("reports a missing fallow as a finding", () => reportsMissingFallow);
});
