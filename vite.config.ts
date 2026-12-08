import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { toJson } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, Function, Option, String as Str, pipe } from "effect";
import { defineConfig } from "vite-plus";

import type { CheckPackageOptions, CheckResult, attwModule } from "#/attw.ts";

/** Turns a path relative to this workspace into an absolute file path. */
const local = (path: string): string => new URL(path, import.meta.url).pathname;

/**
 * Folder of the vendored arethetypeswrong core library.
 * @hime5 vite-plus-adopt.vite-config.attw-lib
 */
const ATTW_LIB = local("upstream/attw-core/lib/");

/**
 * Folder of the vendored arethetypeswrong core tests, which run here too.
 * @hime5 vite-plus-adopt.vite-config.attw-tests
 */
const ATTW_TESTS = local("upstream/attw-core/test/");

/**
 * Virtual module that replaces the upstream compiler hosts with ones built on the local TypeScript.
 * @hime5 vite-plus-adopt.vite-config.virtual-hosts
 */
const VIRTUAL_HOSTS = "\0attw-compiler-hosts";

/**
 * Name node:test imports are aliased to so the upstream tests run under Vitest.
 * @hime5 vite-plus-adopt.vite-config.node-test-shim
 */
const NODE_TEST_SHIM = "attw-node-test";

/**
 * Virtual module behind the node:test alias, exporting Vitest's functions under node:test names.
 * @hime5 vite-plus-adopt.vite-config.virtual-node-test
 */
const VIRTUAL_NODE_TEST = `\0${NODE_TEST_SHIM}`;

/**
 * Virtual module that hands upstream code the bundled TypeScript instead of the typescript package.
 * @hime5 vite-plus-adopt.vite-config.virtual-typescript
 */
const VIRTUAL_TYPESCRIPT = "\0attw-typescript";

/**
 * Folders whose imports are upstream code and so get redirected.
 * @hime5 vite-plus-adopt.vite-config.attw-roots
 */
const ATTW_ROOTS: readonly string[] = [ATTW_LIB, ATTW_TESTS];

/** Tells whether an import comes from the vendored upstream code. */
const isAttwUpstream = (importer: string | undefined): boolean =>
  Option.fromNullishOr(importer).pipe(
    Option.exists((path) =>
      pipe(
        ATTW_ROOTS,
        Arr.some((root) => Str.startsWith(root)(path)),
      ),
    ),
  );

/**
 * Which upstream imports go to which virtual module.
 * @hime5 vite-plus-adopt.vite-config.attw-redirects
 */
const ATTW_REDIRECTS: readonly (readonly [(id: string) => boolean, string])[] = [
  [(id): boolean => Str.endsWith("/multiCompilerHost.js")(id), VIRTUAL_HOSTS],
  [(id): boolean => id === "typescript", VIRTUAL_TYPESCRIPT],
];

/** Finds the virtual module an upstream import is sent to, if any. */
const attwRedirect = (id: string, importer: string | undefined): Option.Option<string> =>
  Arr.findFirst(ATTW_REDIRECTS, ([matches]) => matches(id)).pipe(
    Option.filter(() => isAttwUpstream(importer)),
    Option.map(([, target]) => target),
  );

/** Resolves the node:test shim and the upstream redirects to their virtual modules. */
const redirect = (id: string, importer: string | undefined): Option.Option<string> =>
  Option.liftPredicate(VIRTUAL_NODE_TEST, () => id === NODE_TEST_SHIM).pipe(
    Option.orElse(() => attwRedirect(id, importer)),
  );

/**
 * Source code of each virtual module the redirects point at.
 * @hime5 vite-plus-adopt.vite-config.virtual-modules
 */
const VIRTUAL_MODULES: Readonly<Record<string, string>> = {
  [VIRTUAL_HOSTS]: pipe(
    [
      `import minimalLibDts from ${toJson(`${ATTW_LIB}internal/minimalLibDts.js`)};`,
      `import { createCompilerHostWrapperWith, createCompilerHostsWith } from ${toJson(local("src/typescript/compiler-hosts.ts"))};`,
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

/**
 * Vite plugin that serves the redirects and virtual modules so upstream code runs on the local
 * TypeScript.
 * @hime5 vite-plus-adopt.vite-config.attw-upstream
 */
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

/**
 * Imports the built bundle of the package, so the pack step checks types with the code being
 * published.
 */
const loadBuiltAttw = (): Promise<{ readonly attwModule: typeof attwModule }> =>
  import(new URL("./dist/attw.mjs", import.meta.url).href);

/**
 * Type-export checker for the pack step that runs through the freshly built bundle instead of the
 * upstream package.
 * @hime5 vite-plus-adopt.vite-config.built-attw
 */
const builtAttw = {
  createPackageFromTarballData: Function.identity,
  checkPackage: (tarball: Uint8Array, options: CheckPackageOptions): Promise<CheckResult> =>
    Effect.promise(loadBuiltAttw).pipe(
      Effect.flatMap((built) =>
        Effect.promise(() => built.attwModule.checkPackage(tarball, options)),
      ),
      Effect.runPromise,
    ),
};

export default defineConfig({
  msch: {
    fallow: {
      dynamicallyLoaded: ["src/typescript/compiler-hosts.ts", "src/typescript/index.ts"],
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
      { find: /^@arethetypeswrong\/core$/u, replacement: local("src/attw.ts") },
      { find: /^@arethetypeswrong\/core\/utils$/u, replacement: `${ATTW_LIB}utils.js` },
      { find: /^#internal\/(?<path>.*)$/u, replacement: `${ATTW_LIB}internal/$<path>` },
      { find: /^node:test$/u, replacement: NODE_TEST_SHIM },
      { find: /^vitest$/u, replacement: "vite-plus/test" },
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
      verify: { command: [], dependsOn: ["size"] },
      build: {
        command: "vp pack",
        dependsOn: [{ task: "build", from: "dependencies" }],
        cache: LOCKED,
      },
      test: {
        command: "vp test run",
        dependsOn: ["build", "@r_masseater/h56m#native"],
        cache: LOCKED,
      },
      size: { command: "size-limit", dependsOn: ["build"] },
    },
  },
});
