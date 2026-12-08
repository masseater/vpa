import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { directoryWith } from "#/fixture.test.support.ts";

import { fallowCheck } from "./fallow-check.ts";

/**
 * Small package with an entry file and an orphan file that fallow reports as unused.
 * @hime5 vite-plus-adopt.test.fallow-check.project
 */
const PROJECT = {
  "package.json": toJson({ name: "fixture", type: "module", main: "src/index.ts" }),
  "src/index.ts": "export const used = 1;\n",
  "src/orphan.ts": "export const orphan = 2;\n",
};

/**
 * Checks that each fallow finding is reported with its rule and file, such as the unused orphan
 * file.
 * @hime5 vite-plus-adopt.test.fallow-check.reports-each-finding
 */
const reportsEachFindingByRuleAndFile = Effect.gen(function* reportsEachFindingByRuleAndFile() {
  const root = yield* directoryWith(PROJECT);
  const report = yield* fallowCheck({ root, config: { fallow: {} }, range: "HEAD" });
  const found = Option.getOrThrow(report);
  assertTrue(!found.valid);
  deepStrictEqual(
    pipe(
      found.findings,
      Arr.filter(({ rule }) => rule === "fallow/unused-file"),
      Arr.map(({ file }) => file),
      Arr.dedupe,
    ),
    ["src/orphan.ts"],
  );
});

/**
 * Checks that a project without the orphan file passes with no findings.
 * @hime5 vite-plus-adopt.test.fallow-check.passes-when-clean
 */
const passesWhenFallowExitsCleanly = Effect.gen(function* passesWhenFallowExitsCleanly() {
  const root = yield* directoryWith({
    "package.json": PROJECT["package.json"],
    "src/index.ts": PROJECT["src/index.ts"],
  });
  const report = yield* fallowCheck({ root, config: { fallow: {} }, range: "HEAD" });
  deepStrictEqual(Option.getOrThrow(report), { valid: true, findings: [] });
});

layer(fixtureLayer)("fallowCheck", (it) => {
  it.effect(
    "reports each fallow finding with its rule and file",
    () => reportsEachFindingByRuleAndFile,
  );

  it.effect("passes when fallow exits cleanly", () => passesWhenFallowExitsCleanly);
});
