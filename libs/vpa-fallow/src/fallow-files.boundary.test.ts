import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Order, Path, String as Str, pipe } from "effect";

import { CLEAN_PROJECT, LAUNCHER, directoryWith } from "./fallow-check.test.fixture.ts";
import type { Files, FixtureServices } from "./fallow-check.test.fixture.ts";
import { analyzedFiles } from "./fallow-files.ts";

type Settings = Parameters<typeof analyzedFiles>[0]["settings"];

type Failure = Effect.Error<ReturnType<typeof analyzedFiles>>;

/** @hime5 vpa-fallow.test.fallow-files.odd-names */
const ODD_NAMES: Files = {
  "apps/web/package.json": toJson({ name: "web" }),
  "docs/guide.md": "# Guide\n",
  "src/100%.ts": "export const share = 1;\n",
  "src/[id]/a page.ts": "export const page = 1;\n",
  "src/build/left-out.ts": "export const built = 1;\n",
  "src/index.test.ts": "export const tested = 1;\n",
  "src/look.css": "a { color: red; }\n",
  "src/日本.ts": "export const place = 1;\n",
};

/** @hime5 vpa-fallow.test.fallow-files.project */
const PROJECT: Files = {
  ...CLEAN_PROJECT,
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
  ...ODD_NAMES,
};

const analyzedIn = (
  files: Files,
  settings: Settings,
): Effect.Effect<readonly string[], Failure, FixtureServices> =>
  Effect.gen(function* analyzed() {
    const path = yield* Path.Path;
    const root = yield* directoryWith(files);
    const found = yield* analyzedFiles({ root, launcher: path.join(root, LAUNCHER), settings });
    return pipe(
      found,
      Arr.sortWith((file) => file, Order.String),
    );
  });

/** @hime5 vpa-fallow.test.fallow-files.names-as-git-does */
const namesAsGitDoes = Effect.gen(function* namesAsGitDoes() {
  const found = yield* analyzedIn(PROJECT, { production: true, ignorePatterns: ["src/100%.ts"] });
  deepStrictEqual(found, [
    "apps/web/package.json",
    "package.json",
    "pnpm-workspace.yaml",
    "src/[id]/a page.ts",
    "src/index.test.ts",
    "src/index.ts",
    "src/look.css",
    "src/日本.ts",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-files.tells-why-refused */
const tellsWhyRefused = Effect.gen(function* tellsWhyRefused() {
  const { message } = yield* Effect.flip(analyzedIn(CLEAN_PROJECT, { unusedFiles: true }));
  assertTrue(Str.includes("unknown field `unusedFiles`")(message));
  assertTrue(Str.includes("the fallow key of vite.config.ts")(message));
});

layer(nodeLayer)("analyzedFiles", (it) => {
  it.effect(
    "names each file as Git does, with those that only one of the runs reads",
    () => namesAsGitDoes,
  );

  it.effect("fails with the words of fallow when it refuses the settings", () => tellsWhyRefused);
});
