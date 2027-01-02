import { fileURLToPath } from "node:url";

import { toJson, toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type * as TypeScriptApi from "#/upstream-modules/typescript/index.ts";

const local = (path: string): string =>
  toPosix(fileURLToPath(new URL(`../../${path}`, import.meta.url)));

/** @hime5 vpa-attw.upstream-modules.typescript-api */
const TYPESCRIPT_API = toPosix(fileURLToPath(new URL("./typescript/index.ts", import.meta.url)));

/** @hime5 vpa-attw.upstream-modules.host-export */
const HOST_EXPORT = {
  hosts: "createCompilerHostsWith",
  wrapper: "createCompilerHostWrapperWith",
} as const satisfies Readonly<Record<string, keyof typeof TypeScriptApi>>;

/** @hime5 vpa-attw.upstream-modules.namespace-export */
const NAMESPACE_EXPORT = "ts" satisfies keyof typeof TypeScriptApi;

/** @hime5 vpa-attw.upstream-modules.attw-lib */
export const ATTW_LIB = local("upstream/attw-core/lib/");

/** @hime5 vpa-attw.upstream-modules.attw-tests */
const ATTW_TESTS = local("upstream/attw-core/test/");

/** @hime5 vpa-attw.upstream-modules.virtual-hosts */
const VIRTUAL_HOSTS = "\0attw-compiler-hosts";

/** @hime5 vpa-attw.upstream-modules.node-test-shim */
export const NODE_TEST_SHIM = "attw-node-test";

/** @hime5 vpa-attw.upstream-modules.virtual-node-test */
const VIRTUAL_NODE_TEST = `\0${NODE_TEST_SHIM}`;

/** @hime5 vpa-attw.upstream-modules.virtual-typescript */
const VIRTUAL_TYPESCRIPT = "\0attw-typescript";

/** @hime5 vpa-attw.upstream-modules.attw-roots */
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

/** @hime5 vpa-attw.upstream-modules.attw-redirects */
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

/** @hime5 vpa-attw.upstream-modules.virtual-modules */
const VIRTUAL_MODULES: Readonly<Record<string, string>> = {
  [VIRTUAL_HOSTS]: pipe(
    [
      `import minimalLibDts from ${toJson(`${ATTW_LIB}internal/minimalLibDts.js`)};`,
      `import { ${HOST_EXPORT.wrapper}, ${HOST_EXPORT.hosts} } from ${toJson(TYPESCRIPT_API)};`,
      `export const createCompilerHosts = (fs) => ${HOST_EXPORT.hosts}(fs, minimalLibDts);`,
      "export function CompilerHostWrapper(fs, moduleResolution) {",
      `  return ${HOST_EXPORT.wrapper}(fs, moduleResolution, minimalLibDts);`,
      "}",
    ],
    Arr.join("\n"),
  ),
  [VIRTUAL_TYPESCRIPT]: pipe(
    [
      `import { ${NAMESPACE_EXPORT} } from ${toJson(TYPESCRIPT_API)};`,
      `export default ${NAMESPACE_EXPORT};`,
    ],
    Arr.join("\n"),
  ),
  [VIRTUAL_NODE_TEST]:
    'export { afterAll as after, describe, test, test as default } from "vite-plus/test";',
};

/** @hime5 vpa-attw.upstream-modules.attw-upstream */
export const attwUpstream = {
  name: "attw-upstream-redirects",
  enforce: "pre",
  resolveId: {
    order: "pre",
    handler: (id: string, importer: string | undefined): string | undefined =>
      Option.getOrUndefined(redirect(id, importer)),
  },
  load: (id: string): string | undefined => VIRTUAL_MODULES[id],
} as const;
