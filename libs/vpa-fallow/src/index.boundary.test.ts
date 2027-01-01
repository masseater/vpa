import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { toJson } from "@r_masseater/quinvaro";
import { checkTool, fixTool } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str } from "effect";
import type { Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { fallow } from "./index.ts";

/** @hime5 vpa-fallow.test.index.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-fallow.test.index.settings */
const SETTINGS = { entry: ["src/index.ts"] };

/** @hime5 vpa-fallow.test.index.stand-in */
const STAND_IN = Arr.join(
  [
    'const fs = require("node:fs");',
    'const config = process.argv[process.argv.indexOf("--config") + 1];',
    "fs.writeFileSync(process.argv.at(-1), JSON.stringify({ gate_outcomes: {} }));",
    "console.log(JSON.stringify({ runs: [], files: [] }));",
    'console.error("0.1s WARN " + fs.readFileSync(config, "utf8"));',
    "",
  ],
  "\n",
);

const repositoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, Services> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-fallow-test-" });
    const written = {
      "vite.config.ts": `export default { fallow: ${toJson(SETTINGS)} };\n`,
      "node_modules/fallow/bin/fallow": STAND_IN,
      ...files,
    };
    yield* Effect.forEach(
      Rec.toEntries(written),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    );
    yield* run("git", ["init", "-q"], { cwd: root });
    return root;
  }).pipe(Effect.orDie);

/** @hime5 vpa-fallow.test.index.hands-over-its-key */
const handsOverItsKey = Effect.gen(function* handsOverItsKey() {
  const root = yield* repositoryWith({});
  const { findings } = yield* checkTool(fallow(), root);
  deepStrictEqual(findings, [{ rule: "warning", file: ".", message: toJson(SETTINGS) }]);
});

/** @hime5 vpa-fallow.test.index.refuses-own-files */
const refusesOwnFiles = Effect.gen(function* refusesOwnFiles() {
  const root = yield* repositoryWith({
    ".fallow.toml": "",
    ".fallowrc.json": "{}\n",
    "apps/.fallowrc.jsonc": "{}\n",
    "fallow.toml": "",
  });
  const { message } = yield* Effect.flip(checkTool(fallow(), root));
  deepStrictEqual(Str.split(message, "\n"), [
    "vite.config.ts の外に設定がある。必要なものを vite.config.ts の fallow に移して消す",
    "  .fallow.toml",
    "  .fallowrc.json",
    "  apps/.fallowrc.jsonc",
    "  fallow.toml",
  ]);
});

/** @hime5 vpa-fallow.test.index.refuses-to-fix */
const refusesToFix = Effect.gen(function* refusesToFix() {
  const root = yield* repositoryWith({});
  const { message } = yield* Effect.flip(fixTool(fallow(), root));
  strictEqual(message, "指摘を直す機能は無い");
});

/** @hime5 vpa-fallow.test.index.load-entry */
const LOAD_ENTRY = `
import { registerHooks } from "node:module";
import "@r_masseater/vpa";
const loaded = [];
registerHooks({
  load: (url, context, nextLoad) => {
    loaded.push(url.split("/").at(-1));
    return nextLoad(url, context);
  },
});
await import(process.argv[1]);
process.stdout.write(loaded.sort().join(" "));
`;

/** @hime5 vpa-fallow.test.index.loads-no-check */
const loadsNoCheck = Effect.gen(function* loadsNoCheck() {
  const loaded = yield* run(
    "node",
    ["--input-type=module", "--eval", LOAD_ENTRY, import.meta.resolve("./index.ts")],
    { cwd: "." },
  );
  strictEqual(loaded, "fallow-tool.ts index.ts package.json settings.ts");
});

layer(nodeLayer)("vpa-fallow", (it) => {
  it.effect("hands fallow the settings of its key", () => handsOverItsKey);

  it.effect("refuses the config files that fallow reads by itself", () => refusesOwnFiles);

  it.effect("refuses to fix", () => refusesToFix);

  it.effect("loads its settings alone until a check runs", () => loadsNoCheck);
});
