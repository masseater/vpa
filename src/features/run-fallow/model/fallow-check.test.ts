import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { directoryWith } from "#/shared/lib/fixture.test.support.ts";
import { toJson } from "#/shared/lib/json.ts";

import { fallowCheck } from "./fallow-check.ts";

const PROJECT = {
  "package.json": toJson({ name: "fixture", type: "module", main: "src/index.ts" }),
  "src/index.ts": "export const used = 1;\n",
  "src/orphan.ts": "export const orphan = 2;\n",
};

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

layer(fixtureLayer)("fallowCheck", (it) => {
  it.effect(
    "reports each fallow finding with its rule and file",
    () => reportsEachFindingByRuleAndFile,
  );
});
