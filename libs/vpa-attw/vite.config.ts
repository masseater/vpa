import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { toJson, toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Function, Option, String as Str, pipe } from "effect";
import { defineConfig } from "vite-plus";

import type * as AttwModule from "#/attw.ts";
import type { CheckPackageOptions, CheckResult } from "#attw-upstream/index.js";

const local = (path: string): string => toPosix(`${import.meta.dirname}/${path}`);

/** @hime5 vpa-attw.vite-config.attw-lib */
const ATTW_LIB = local("upstream/attw-core/lib/");

/** @hime5 vpa-attw.vite-config.attw-tests */
const ATTW_TESTS = local("upstream/attw-core/test/");

/** @hime5 vpa-attw.vite-config.virtual-hosts */
const VIRTUAL_HOSTS = "\0attw-compiler-hosts";

/** @hime5 vpa-attw.vite-config.node-test-shim */
const NODE_TEST_SHIM = "attw-node-test";

/** @hime5 vpa-attw.vite-config.virtual-node-test */
const VIRTUAL_NODE_TEST = `\0${NODE_TEST_SHIM}`;

/** @hime5 vpa-attw.vite-config.virtual-typescript */
const VIRTUAL_TYPESCRIPT = "\0attw-typescript";

/** @hime5 vpa-attw.vite-config.attw-roots */
const ATTW_ROOTS: readonly string[] = [ATTW_LIB, ATTW_TESTS];

const isAttwUpstream = (importer: string | undefined): boolean =>
  Option.fromNullishOr(importer).pipe(
    Option.exists((path) =>
      pipe(
        ATTW_ROOTS,
        Arr.some((root) => Str.startsWith(root)(toPosix(path))),
      ),
    ),
  );

/** @hime5 vpa-attw.vite-config.attw-redirects */
const ATTW_REDIRECTS: readonly (readonly [(id: string) => boolean, string])[] = [
  [(id): boolean => Str.endsWith("/multiCompilerHost.js")(id), VIRTUAL_HOSTS],
  [(id): boolean => id === "typescript", VIRTUAL_TYPESCRIPT],
];

const attwRedirect = (id: string, importer: string | undefined): Option.Option<string> =>
  Arr.findFirst(ATTW_REDIRECTS, ([matches]) => matches(id)).pipe(
    Option.filter(() => isAttwUpstream(importer)),
    Option.map(([, target]) => target),
  );

const redirect = (id: string, importer: string | undefined): Option.Option<string> =>
  Option.liftPredicate(VIRTUAL_NODE_TEST, () => id === NODE_TEST_SHIM).pipe(
    Option.orElse(() => attwRedirect(id, importer)),
  );

/** @hime5 vpa-attw.vite-config.virtual-modules */
const VIRTUAL_MODULES: Readonly<Record<string, string>> = {
  [VIRTUAL_HOSTS]: pipe(
    [
      `import minimalLibDts from ${toJson(`${ATTW_LIB}internal/minimalLibDts.js`)};`,
      `import { createCompilerHostWrapperWith, createCompilerHostsWith } from ${toJson(local("src/typescript/compiler-host/index.ts"))};`,
      "export const createCompilerHosts = (fs) => createCompilerHostsWith(fs, minimalLibDts);",
      "export function CompilerHostWrapper(fs, moduleResolution) {",
      "  return createCompilerHostWrapperWith(fs, moduleResolution, minimalLibDts);",
      "}",
    ],
    Arr.join("\n"),
  ),
  [VIRTUAL_TYPESCRIPT]: pipe(
    [
      `import { ts } from ${toJson(local("src/typescript/index.ts"))};`,
      `export * from ${toJson(local("src/typescript/index.ts"))};`,
      "export default ts;",
    ],
    Arr.join("\n"),
  ),
  [VIRTUAL_NODE_TEST]:
    'export { afterAll as after, describe, test, test as default } from "vite-plus/test";',
};

/** @hime5 vpa-attw.vite-config.attw-upstream */
const attwUpstream = {
  name: "attw-upstream-redirects",
  enforce: "pre",
  resolveId: {
    order: "pre",
    handler: (id: string, importer: string | undefined): string | undefined =>
      Option.getOrUndefined(redirect(id, importer)),
  },
  load: (id: string): string | undefined => VIRTUAL_MODULES[id],
} as const;

const loadBuiltAttw = (): Promise<typeof AttwModule> =>
  import(new URL("./dist/module.mjs", import.meta.url).href);

/** @hime5 vpa-attw.vite-config.built-attw */
const builtAttw = {
  createPackageFromTarballData: Function.identity,
  checkPackage: (tarball: Uint8Array, options: CheckPackageOptions): Promise<CheckResult> =>
    Effect.promise(loadBuiltAttw).pipe(
      Effect.flatMap((built) =>
        Effect.promise(() =>
          built.checkPackage(built.createPackageFromTarballData(tarball), options),
        ),
      ),
      Effect.runPromise,
    ),
};

export default defineConfig({
  msch: {
    oracles: true,
    fallow: {
      dynamicallyLoaded: ["src/typescript/compiler-host/index.ts", "src/typescript/index.ts"],
      ignoreDependencies: [
        "@andrewbranch/untar.js",
        "@loaderkit/resolve",
        "cjs-module-lexer",
        "fflate",
        "validate-npm-package-name",
      ],
    },
    publish: { installSize: "75 MB" },
  },
  tsconfig: "tsconfig.json",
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
        dependsOn: [{ task: "build", from: "dependencies" }],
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
