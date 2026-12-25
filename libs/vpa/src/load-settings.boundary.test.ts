import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str, pipe } from "effect";
import type { Scope } from "effect";

import { loadConfig } from "./load-settings.ts";
import type { ToolServices } from "./tool.ts";

/** @hime5 vpa.test.load-settings.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

/** @hime5 vpa.test.load-settings.fixture */
interface Fixture {
  readonly files: Readonly<Record<string, string>>;
  readonly links?: Readonly<Record<string, string>>;
}

const directoryOf = ({
  files,
  links = {},
}: Fixture): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const made = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-config-" });
    const root = yield* fs.realPath(made);
    const placed = (file: string): Effect.Effect<string> => {
      const target = path.join(root, file);
      return fs
        .makeDirectory(path.dirname(target), { recursive: true })
        .pipe(Effect.as(target), Effect.orDie);
    };
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, text]) =>
        placed(file).pipe(Effect.flatMap((target) => fs.writeFileString(target, text))),
      { concurrency: 1, discard: true },
    );
    yield* Effect.forEach(
      Rec.toEntries(links),
      ([file, linkedTo]) =>
        placed(file).pipe(
          Effect.flatMap((target) => fs.symlink(path.join(root, linkedTo), target)),
        ),
      { concurrency: 1, discard: true },
    );
    return root;
  }).pipe(Effect.orDie);

const ranBy = (fixture: Fixture): Effect.Effect<readonly string[], never, FixtureServices> =>
  Effect.gen(function* ran() {
    const path = yield* Path.Path;
    const root = yield* directoryOf(fixture);
    const { files } = yield* loadConfig(root).pipe(Effect.orDie);
    return pipe(
      files,
      Arr.map((file) => path.relative(root, file)),
      Arr.filter((file) => !Str.startsWith("..")(file)),
      Arr.sortBy(Str.Order),
    );
  });

/** @hime5 vpa.test.load-settings.linked */
const linked = Effect.gen(function* linked() {
  const files = yield* ranBy({
    files: {
      "node_modules/installed/index.js": "export default 1;\n",
      "node_modules/installed/package.json":
        '{ "name": "installed", "type": "module", "exports": "./index.js" }',
      "own.ts": "export default 2;\n",
      "packages/linked/package.json":
        '{ "name": "linked", "type": "module", "exports": "./src/index.ts" }',
      "packages/linked/src/index.ts": 'export { deep as default } from "./deep.ts";\n',
      "packages/linked/src/deep.ts": "export const deep = 3;\n",
      "required.cjs": "module.exports = 4;\n",
      "vite.config.ts": `import { createRequire } from "node:module";
import installed from "installed";
import linked from "linked";
import own from "./own.ts";
const required = createRequire(import.meta.url)("./required.cjs");
export default { words: { installed, linked, own, required } };
`,
    },
    links: { "node_modules/linked": "packages/linked" },
  });
  deepStrictEqual(files, [
    "own.ts",
    "packages/linked/src/deep.ts",
    "packages/linked/src/index.ts",
    "required.cjs",
    "vite.config.ts",
  ]);
});

/** @hime5 vpa.test.load-settings.alone */
const alone = Effect.gen(function* alone() {
  const files = yield* ranBy({ files: { "vite.config.ts": "export default { words: {} };\n" } });
  deepStrictEqual(files, ["vite.config.ts"]);
});

layer(fixtureLayer)("loading vite.config", (it) => {
  it.effect("names every file outside node_modules whose code the config ran", () =>
    Effect.scoped(linked),
  );

  it.effect("names the config itself and not the bundle that Vite writes beside it", () =>
    Effect.scoped(alone),
  );
});
