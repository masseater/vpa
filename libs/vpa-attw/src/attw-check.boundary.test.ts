import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { isInside, toJson } from "@r_masseater/quinvaro";
import { checkTool } from "@r_masseater/vpa/run";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Record as Rec,
  Ref,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { attw } from "./index.ts";
import type { Settings } from "./settings.ts";

type Outcome = Effect.Success<ReturnType<typeof checkTool>>;

type Failure = Effect.Error<ReturnType<typeof checkTool>>;

/** @hime5 vpa-attw.test.attw-check.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-attw.test.attw-check.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 vpa-attw.test.attw-check.manifest */
type Manifest = Readonly<Record<string, unknown>>;

/** @hime5 vpa-attw.test.attw-check.timeout */
const TIMEOUT = { timeout: 120_000 };

/** @hime5 vpa-attw.test.attw-check.published */
const PUBLISHED: Manifest = {
  name: "fixture-package",
  version: "0.0.0",
  type: "module",
  files: ["dist"],
};

/** @hime5 vpa-attw.test.attw-check.modern */
const MODERN = { types: "./dist/index.d.mts", default: "./dist/index.mjs" };

/** @hime5 vpa-attw.test.attw-check.script */
const SCRIPT: Files = { "dist/index.mjs": "export const one = 1;\n" };

/** @hime5 vpa-attw.test.attw-check.typed-script */
const TYPED_SCRIPT: Files = {
  ...SCRIPT,
  "dist/index.d.mts": "export declare const one: 1;\n",
};

const packageIn = (directory: string, manifest: Manifest, files: Files): Files =>
  Rec.mapKeys(
    { "package.json": toJson({ ...PUBLISHED, ...manifest }), ...files },
    (file) => `${directory}/${file}`,
  );

const repositoryWith = (
  files: Files,
  settings: Settings = {},
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-attw-test-" });
    const written = {
      "package.json": toJson({ private: true, packageManager: "pnpm@12.29.0" }),
      "vite.config.ts": `export default { attw: ${toJson(settings)} };\n`,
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
    yield* spawner.exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    return root;
  }).pipe(Effect.orDie);

const checked = (
  root: string,
  given: readonly string[] = [],
): Effect.Effect<Outcome, Failure, FixtureServices> => checkTool(attw(), root, given);

const saidIn = ({ findings }: Outcome): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ file, message }) => `${file}: ${message}`),
    Arr.sortWith((text) => text, Order.String),
  );

/** @hime5 vpa-attw.test.attw-check.fine */
const FINE: Files = {
  ...packageIn("typed", { exports: { ".": MODERN } }, TYPED_SCRIPT),
  ...packageIn(
    "from-publish-config",
    {
      exports: { ".": "./src/index.ts", "./kit.css": "./src/kit.css" },
      publishConfig: { exports: { ".": MODERN, "./kit.css": "./dist/kit.css" } },
    },
    { ...TYPED_SCRIPT, "dist/kit.css": ":root {}\n" },
  ),
  ...packageIn(
    "command",
    { bin: "./dist/index.mjs" },
    { "dist/index.mjs": "#!/usr/bin/env node\n", "dist/index.d.mts": "export {};\n" },
  ),
  ...packageIn("words", {}, { "dist/words.txt": "Words.\n" }),
};

/** @hime5 vpa-attw.test.attw-check.unpublished */
const UNPUBLISHED: Files = {
  "unversioned/package.json": toJson({ name: "fixture-package", exports: "./gone.mjs" }),
  "private/package.json": toJson({ ...PUBLISHED, private: true, exports: "./gone.mjs" }),
};

/** @hime5 vpa-attw.test.attw-check.passes */
const passes = Effect.gen(function* passes() {
  const root = yield* repositoryWith({ ...FINE, ...UNPUBLISHED });
  const outcome = yield* checked(root);
  deepStrictEqual(outcome, { files: 4, findings: [] });
});

/** @hime5 vpa-attw.test.attw-check.untyped */
const UNTYPED = packageIn("untyped", { exports: { ".": MODERN } }, SCRIPT);

/** @hime5 vpa-attw.test.attw-check.untyped-said */
const UNTYPED_SAID = [
  "untyped/package.json: UntypedResolution (. bundler)",
  "untyped/package.json: UntypedResolution (. node16-esm)",
];

/** @hime5 vpa-attw.test.attw-check.broken */
const BROKEN: Files = {
  ...UNTYPED,
  ...packageIn("entryless", {}, TYPED_SCRIPT),
  ...packageIn(
    "imports-nothing",
    { exports: { ".": MODERN } },
    { ...SCRIPT, "dist/index.d.mts": 'export * from "./gone.js";\nexport * from "./lost.js";\n' },
  ),
  ...packageIn(
    "partly-typed",
    { exports: { ".": MODERN, "./other": { ...MODERN, types: "./dist/gone.d.mts" } } },
    TYPED_SCRIPT,
  ),
  ...packageIn(
    "wildcard",
    { exports: { ".": MODERN, "./*": "./dist/*.mjs", "./words/*": "./dist/words/*" } },
    { ...TYPED_SCRIPT, "dist/words/one.txt": "Words.\n" },
  ),
};

/** @hime5 vpa-attw.test.attw-check.reports */
const reports = Effect.gen(function* reports() {
  const root = yield* repositoryWith(BROKEN);
  const outcome = yield* checked(root);
  deepStrictEqual({ files: outcome.files }, { files: 5 });
  deepStrictEqual(saidIn(outcome), [
    "entryless/package.json: NoResolution (. bundler)",
    "entryless/package.json: NoResolution (. node16-esm)",
    "imports-nothing/package.json: InternalResolutionError (dist/index.d.mts ./gone.js bundler)",
    "imports-nothing/package.json: InternalResolutionError (dist/index.d.mts ./gone.js node16)",
    "imports-nothing/package.json: InternalResolutionError (dist/index.d.mts ./lost.js bundler)",
    "imports-nothing/package.json: InternalResolutionError (dist/index.d.mts ./lost.js node16)",
    "partly-typed/package.json: FallbackCondition (./other bundler)",
    "partly-typed/package.json: FallbackCondition (./other node16-esm)",
    ...UNTYPED_SAID,
    "wildcard/package.json: ./* stands for several entry points, so their types were not checked. List them one by one in exports.",
  ]);
});

/** @hime5 vpa-attw.test.attw-check.reports-unreadable-manifests */
const reportsUnreadableManifests = Effect.gen(function* reportsUnreadableManifests() {
  const root = yield* repositoryWith({
    ...UNTYPED,
    "unreadable/package.json": '{ "name": "fixture-package", }\n',
  });
  const outcome = yield* checked(root);
  const [first = "", ...others] = saidIn(outcome);
  deepStrictEqual({ files: outcome.files, others }, { files: 2, others: UNTYPED_SAID });
  assertTrue(Str.startsWith("unreadable/package.json: ")(first));
  assertTrue(Str.includes("Invalid package.json")(first));
});

/** @hime5 vpa-attw.test.attw-check.only-required */
const ONLY_REQUIRED = packageIn(
  "only-required",
  {
    exports: {
      ".": {
        import: MODERN,
        require: { types: "./dist/index.d.mts", default: "./dist/index.cjs" },
      },
    },
  },
  { ...TYPED_SCRIPT, "dist/index.cjs": "exports.one = 1;\n" },
);

/** @hime5 vpa-attw.test.attw-check.follows-settings */
const followsSettings = Effect.gen(function* followsSettings() {
  const outcomes = yield* Effect.forEach(
    [
      {},
      { ignoreResolutions: ["node10"] },
      { ignoreResolutions: ["bundler"], ignoreProblems: ["FalseESM"] },
    ] satisfies readonly Settings[],
    (settings) =>
      repositoryWith({ ...ONLY_REQUIRED, ...UNTYPED }, settings).pipe(Effect.flatMap(checked)),
    { concurrency: "unbounded" },
  );
  deepStrictEqual(pipe(outcomes, Arr.map(saidIn)), [
    UNTYPED_SAID,
    [
      "only-required/package.json: FalseESM (dist/index.d.mts dist/index.cjs)",
      "untyped/package.json: CJSResolvesToESM (. node16-cjs)",
      "untyped/package.json: UntypedResolution (. bundler)",
      "untyped/package.json: UntypedResolution (. node16-cjs)",
      "untyped/package.json: UntypedResolution (. node16-esm)",
    ],
    [
      "only-required/package.json: NoResolution (. node10)",
      "untyped/package.json: CJSResolvesToESM (. node16-cjs)",
      "untyped/package.json: NoResolution (. node10)",
      "untyped/package.json: UntypedResolution (. node16-cjs)",
      "untyped/package.json: UntypedResolution (. node16-esm)",
    ],
  ]);
});

/** @hime5 vpa-attw.test.attw-check.follows-arguments */
const followsArguments = Effect.gen(function* followsArguments() {
  const root = yield* repositoryWith({ ...FINE, ...UNTYPED });
  const typed = yield* checked(root, ["typed", "gone"]);
  const untyped = yield* checked(root, ["typed", "untyped/package.json"]);
  const { message } = yield* Effect.flip(checked(root, ["typed/dist"]));
  deepStrictEqual(typed, { files: 1, findings: [] });
  deepStrictEqual(
    { files: untyped.files, said: saidIn(untyped) },
    { files: 2, said: UNTYPED_SAID },
  );
  assertTrue(Str.includes("検査するファイルが 0 件")(message));
});

/** @hime5 vpa-attw.test.attw-check.tells-why-packing-failed */
const tellsWhyPackingFailed = Effect.gen(function* tellsWhyPackingFailed() {
  const root = yield* repositoryWith(
    packageIn("unpackable", { dependencies: { gone: "workspace:*" } }, TYPED_SCRIPT),
  );
  const { message } = yield* Effect.flip(checked(root));
  assertTrue(Str.includes("unpackable/package.json")(message));
  assertTrue(Str.includes("vp pm pack failed: exit code 1\n")(message));
  assertTrue(Str.includes('Cannot resolve workspace protocol of dependency "gone"')(message));
});

/** @hime5 vpa-attw.test.attw-check.typed-exports */
const TYPED_EXPORTS: Manifest = { exports: { ".": MODERN } };

/** @hime5 vpa-attw.test.attw-check.nested */
const NESTED: Files = {
  ...packageIn("other", TYPED_EXPORTS, TYPED_SCRIPT),
  ...packageIn("outer", TYPED_EXPORTS, TYPED_SCRIPT),
  ...packageIn("outer/inner", TYPED_EXPORTS, TYPED_SCRIPT),
  ...packageIn("outer/inner/deep", TYPED_EXPORTS, TYPED_SCRIPT),
};

const packsIn = (
  root: string,
): Effect.Effect<readonly (readonly string[])[], Failure, FixtureServices> =>
  Effect.gen(function* packs() {
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const running = yield* Ref.make<readonly string[]>([]);
    const started = yield* Ref.make<readonly (readonly string[])[]>([]);
    const entered = (directory: string): Effect.Effect<void, never, Scope.Scope> =>
      Effect.acquireRelease(
        Ref.updateAndGet(running, Arr.append(directory)).pipe(
          Effect.flatMap((together) => Ref.update(started, Arr.append(together))),
        ),
        () => Ref.update(running, Arr.difference([directory])),
      );
    const recording = ChildProcessSpawner.make((command) =>
      Option.liftPredicate(command, ChildProcess.isStandardCommand).pipe(
        Option.filter(({ command: program }) => program === "vp"),
        Option.map(({ options }) => entered(path.relative(root, options.cwd ?? root))),
        Effect.transposeOption,
        Effect.andThen(spawner.spawn(command)),
      ),
    );
    yield* checked(root).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, recording),
    );
    return yield* Ref.get(started);
  });

/** @hime5 vpa-attw.test.attw-check.packs-a-holder-alone */
const packsAHolderAlone = Effect.gen(function* packsAHolderAlone() {
  const root = yield* repositoryWith(NESTED);
  const started = yield* packsIn(root);
  const disturbed = pipe(
    started,
    Arr.flatMap((together) =>
      pipe(
        together,
        Arr.filter((directory) => pipe(together, Arr.some(isInside(directory)))),
      ),
    ),
  );
  deepStrictEqual(disturbed, []);
  deepStrictEqual({ packed: pipe(started, Arr.flatten, Arr.dedupe).length }, { packed: 4 });
});

layer(nodeLayer)("attwCheck", (it) => {
  it.effect(
    "passes the packages whose entry points have types or are no code, and leaves out what npm cannot publish",
    () => passes,
    TIMEOUT,
  );

  it.effect(
    "reports every entry point without types and the entry points that it cannot check",
    () => reports,
    TIMEOUT,
  );

  it.effect(
    "reports a manifest that it cannot read, and checks the other packages",
    () => reportsUnreadableManifests,
    TIMEOUT,
  );

  it.effect(
    "drops the problems that only an ignored resolution shows, and the ignored kinds",
    () => followsSettings,
    TIMEOUT,
  );

  it.effect("checks the packages that the arguments list", () => followsArguments, TIMEOUT);

  it.effect(
    "packs a package that holds another one alone, because packing writes a file for a moment",
    () => packsAHolderAlone,
    TIMEOUT,
  );

  it.effect(
    "tells which package could not be packed and why",
    () => tellsWhyPackingFailed,
    TIMEOUT,
  );
});
