import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Effect, Exit } from "effect";

import { directoryWith, lines } from "#/fixture.test.support.ts";

import { loadSection } from "./config.ts";

/** @hime5 vite-plus-adopt.test.config.config-source A vite.config.ts with a custom dependencyRules section beside the lint settings. */
const CONFIG = lines(
  "export default {",
  '  dependencyRules: { banned: { reason: ["left-pad"] } },',
  '  lint: { rules: { "eslint/no-console": "error" } },',
  "};",
);

/** @hime5 vite-plus-adopt.test.config.reads-custom-section Checks that a custom section is read out of vite.config.ts. */
const readsACustomSection = Effect.gen(function* readsACustomSection() {
  const root = yield* directoryWith({ "vite.config.ts": CONFIG });
  const section = yield* loadSection(root, "dependencyRules");
  deepStrictEqual(section, {
    banned: { reason: ["left-pad"] },
  });
});

/** @hime5 vite-plus-adopt.test.config.fails-on-missing-section Checks that asking for a section the config lacks fails. */
const failsWhenTheSectionIsMissing = Effect.gen(function* failsWhenTheSectionIsMissing() {
  const root = yield* directoryWith({ "vite.config.ts": CONFIG });
  const exit = yield* Effect.exit(loadSection(root, "h56m"));
  assertTrue(Exit.isFailure(exit));
});

/** @hime5 vite-plus-adopt.test.config.fails-without-config-file Checks that loading fails in a folder without vite.config.ts. */
const failsWithoutAConfigFile = Effect.gen(function* failsWithoutAConfigFile() {
  const root = yield* directoryWith({ "package.json": "{}" });
  const exit = yield* Effect.exit(loadSection(root, "h56m"));
  assertTrue(Exit.isFailure(exit));
});

layer(fixtureLayer)("loading vite.config.ts", (it) => {
  it.effect("reads a custom section of vite.config.ts", () => readsACustomSection);

  it.effect("fails when the section is missing", () => failsWhenTheSectionIsMissing);

  it.effect("fails when there is no vite.config file", () => failsWithoutAConfigFile);
});
