import { TSCONFIG_FILE } from "@r_masseater/glossary";
import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { Effect, Function } from "effect";
import { defineConfig } from "vite-plus";

import type * as AttwModule from "#/attw.ts";
import { ATTW_LIB, NODE_TEST_SHIM, attwUpstream } from "#/upstream-modules/index.ts";
import type { CheckPackageOptions, CheckResult } from "#attw-upstream/index.js";

/** @hime5 vpa-attw.vite-config.built-attw */
const builtAttw = {
  createPackageFromTarballData: Function.identity,
  checkPackage: (tarball: Uint8Array, options: CheckPackageOptions): Promise<CheckResult> =>
    Effect.promise(
      (): Promise<typeof AttwModule> => import(new URL("./dist/module.mjs", import.meta.url).href),
    ).pipe(
      Effect.flatMap((built) =>
        Effect.promise(() =>
          built.checkPackage(built.createPackageFromTarballData(tarball), options),
        ),
      ),
      Effect.runPromise,
    ),
};

export default defineConfig({
  presets: {
    oracles: true,
    "published-library": { installSize: "75 MB" },
  },
  tsconfig: TSCONFIG_FILE,
  plugins: [attwUpstream],
  pack: await library({
    directory: import.meta.dirname,
    plugins: [attwUpstream],
    attw: { module: builtAttw, profile: "esm-only", level: "error" },
  }),
  resolve: {
    dedupe: ["vitest"],
    alias: [
      { find: "@arethetypeswrong/core/utils", replacement: `${ATTW_LIB}utils.js` },
      { find: "@arethetypeswrong/core", replacement: `${ATTW_LIB}index.js` },
      { find: /^#internal\/(?<path>.*)$/u, replacement: `${ATTW_LIB}internal/$<path>` },
      { find: "node:test", replacement: NODE_TEST_SHIM },
      { find: "vitest", replacement: "vite-plus/test" },
    ],
  },
  test: {
    testTimeout: 600_000,
    hookTimeout: 600_000,
    include: ["src/**/*.test.ts", "upstream/attw-core/test/**/*.test.ts"],
    server: {
      deps: {
        inline: ["@effect/vitest"],
      },
    },
  },
  run: {
    tasks: {
      build: {
        command: "vp pack",
        cache: lockedCache(),
      },
      test: {
        command: "vp test run",
        dependsOn: ["build"],
        cache: lockedCache(),
      },
    },
  },
});
