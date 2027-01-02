import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { groupOf } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";
import type { Scope } from "effect";

import type { ToolServices } from "./define-tool/index.ts";

/** @hime5 vpa.test.define-config.package */
const PACKAGE = new URL("../", import.meta.url);

const configFile = (module: string, config: string): string => `
import type {} from "vite-plus";
import { defineConfig } from "${module}";
declare module "vite-plus" {
  interface UserConfig {
    words?: { readonly extends?: readonly string[] };
  }
}
export default defineConfig(${config});
`;

/** @hime5 vpa.test.define-config.error-line */
const ERROR_LINE = /error (?<code>TS\d+):/u;

/** @hime5 vpa.test.define-config.check-types */
const CHECK_TYPES = [
  "exec",
  "tsc",
  "--ignoreConfig",
  "--noEmit",
  "--strict",
  "--skipLibCheck",
  "--allowImportingTsExtensions",
  "--module",
  "ESNext",
  "--moduleResolution",
  "bundler",
  "--types",
  "node",
];

const codesIn = (output: string): readonly string[] =>
  pipe(
    Str.split(output, "\n"),
    Arr.map((line) => pipe(line, Str.match(ERROR_LINE), Option.flatMap(groupOf("code")))),
    Arr.getSomes,
  );

const typeErrorsOf: (
  config: string,
) => Effect.Effect<readonly string[], never, Scope.Scope | ToolServices> = Effect.fn(
  function* typeErrorsOf(config: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const cwd = yield* path.fromFileUrl(PACKAGE);
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-types-" });
    const module = path.join(cwd, "src", "define-config.ts");
    const file = path.join(root, "config.ts");
    yield* fs.symlink(path.join(cwd, "node_modules"), path.join(root, "node_modules"));
    yield* fs.writeFileString(file, configFile(module, config));
    const output = yield* run("vp", [...CHECK_TYPES, file], { cwd }).pipe(
      Effect.catchTag("CommandFailed", ({ output: printed }) => Effect.succeed(printed)),
    );
    return codesIn(output);
  },
  Effect.orDie,
);

/** @hime5 vpa.test.define-config.load-entry */
const LOAD_ENTRY = `
import { registerHooks } from "node:module";
const loaded = [];
registerHooks({
  load: (url, context, nextLoad) => {
    loaded.push(url);
    return nextLoad(url, context);
  },
});
const hasVitePlus = () => loaded.some((url) => url.includes("/node_modules/vite-plus/"));
const { defineConfig } = await import(process.argv[1]);
const before = hasVitePlus();
const { fmt } = await defineConfig({ fmt: { semi: false } });
process.stdout.write(JSON.stringify({ before, after: hasVitePlus(), fmt }));
`;

layer(platformLayer)("defineConfig", (it) => {
  it.effect("loads Vite+ when a config is defined, not when vpa is imported", () =>
    Effect.gen(function* lazily() {
      const output = yield* run(
        "node",
        ["--input-type=module", "--eval", LOAD_ENTRY, import.meta.resolve("./index.ts")],
        { cwd: "." },
      );
      deepStrictEqual(output, '{"before":false,"after":true,"fmt":{"semi":false}}');
    }).pipe(Effect.orDie),
  );

  it.effect("accepts the key of a tool beside the keys of Vite+", () =>
    Effect.gen(function* rightKeys() {
      const errors = yield* typeErrorsOf('{ words: { extends: ["all"] }, fmt: {} }');
      deepStrictEqual(errors, []);
    }).pipe(Effect.scoped),
  );

  it.effect("does not type-check with a mistyped key beside a right one", () =>
    Effect.gen(function* mistypedKey() {
      const errors = yield* typeErrorsOf('{ words: { extends: ["all"] }, wrods: {} }');
      deepStrictEqual(errors, ["TS2561"]);
    }).pipe(Effect.scoped),
  );

  it.effect("does not type-check with an unknown key inside the settings of a tool", () =>
    Effect.gen(function* unknownSetting() {
      const errors = yield* typeErrorsOf('{ words: { extends: ["all"], ignore: ["a.md"] } }');
      deepStrictEqual(errors, ["TS2353"]);
    }).pipe(Effect.scoped),
  );
});
