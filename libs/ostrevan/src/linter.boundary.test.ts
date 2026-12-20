import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import type { Finding, Outcome, ToolError, ToolServices } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { Settings } from "#/index.ts";
import { definePlugin, defineRule, nativePlugin } from "#/index.ts";

import { linter } from "./linter.ts";

/** @hime5 ostrevan.test.linter.fixture-services */
type FixtureServices = ToolServices | Scope.Scope;

/** @hime5 ostrevan.test.linter.files */
const FILES = {
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "package.json": '{ "name": "root", "devDependencies": { "left-pad": "1.0.0" } }\n',
  "libs/a/package.json": '{ "name": "a", "dependencies": { "left-pad": "github:x/left-pad" } }\n',
  "libs/b/package.json": '{ "name": "b", "dependencies": { "effect": "4.0.0" } }\n',
};

/** @hime5 ostrevan.test.linter.native */
const NATIVE = new URL("../test-plugin/Cargo.toml", import.meta.url).href;

/** @hime5 ostrevan.test.linter.native-timeout */
const NATIVE_TIMEOUT = 600_000;

const repository = (): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "ostrevan-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(FILES),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

const checked = (settings: Settings): Effect.Effect<Outcome, ToolError, FixtureServices> =>
  repository().pipe(
    Effect.flatMap((root) =>
      linter.check({ key: "ostrevan", root, configFiles: [], settings, arguments: [] }),
    ),
  );

/** @hime5 ostrevan.test.linter.by-place */
const ByPlace = Order.mapInput(Str.Order, ({ rule, file }: Finding) => `${rule} ${file}`);

const placesOf = (outcome: Outcome): readonly string[] =>
  pipe(
    outcome.findings,
    Arr.sortBy(ByPlace),
    Arr.map(({ rule, file }) => `${rule} ${file}`),
  );

/** @hime5 ostrevan.test.linter.named */
const named = defineRule({
  meta: { description: "Reports the dependencies that the marker rule names" },
  check: ({ dependencies, optionsOf }) => {
    const names = pipe(
      optionsOf("marker"),
      Option.flatMap(({ name }) => Option.liftPredicate(name, Str.isString)),
      Option.toArray,
    );
    return Effect.succeed(
      pipe(
        dependencies,
        Arr.filter(({ name }) => Arr.contains(names, name)),
        Arr.map(({ manifest }) => ({ file: manifest, message: "named" })),
      ),
    );
  },
});

/** @hime5 ostrevan.test.linter.marker */
const marker = defineRule({
  meta: { description: "Holds the name that named reports" },
  check: () => Effect.succeed([]),
});

/** @hime5 ostrevan.test.linter.own */
const own = Effect.gen(function* own() {
  const outcome = yield* checked({
    plugins: { local: definePlugin({ rules: { named, marker } }) },
    rules: { "local/named": "error", "local/marker": ["error", { name: "left-pad" }] },
  });
  deepStrictEqual(placesOf(outcome), [
    "local/named libs/a/package.json",
    "local/named package.json",
  ]);
});

/** @hime5 ostrevan.test.linter.rust */
const rust = Effect.gen(function* rust() {
  const outcome = yield* checked({
    plugins: { rs: nativePlugin(NATIVE) },
    rules: { "rs/no-git-specifier": "error" },
  });
  deepStrictEqual(placesOf(outcome), ["rs/no-git-specifier libs/a/package.json"]);
});

layer(fixtureLayer)("ostrevan", (it) => {
  it.effect("runs TypeScript rules on the dependencies of every workspace", () => own);

  it.effect("runs a rule written in Rust on the same dependencies", () => rust, {
    timeout: NATIVE_TIMEOUT,
  });
});
