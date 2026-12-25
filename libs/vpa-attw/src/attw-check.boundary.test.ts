import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { isInside, toJson } from "@r_masseater/quinvaro";
import { checkTool, fixTool } from "@r_masseater/vpa/run";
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

import { problemKindInfo } from "#attw-upstream/problems.js";

import { attw } from "./index.ts";
import type { Settings } from "./settings.ts";

type Outcome = Effect.Success<ReturnType<typeof checkTool>>;

type Failure = Effect.Error<ReturnType<typeof checkTool>>;

type Finding = Outcome["findings"][number];

type ProblemKind = keyof typeof problemKindInfo;

type Change = ReturnType<FileSystem.FileSystem["remove"]>;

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

/** @hime5 vpa-attw.test.attw-check.classic */
const CLASSIC = { types: "./dist/index.d.cts", default: "./dist/index.cjs" };

/** @hime5 vpa-attw.test.attw-check.default-type */
const DEFAULT_TYPE = "declare const one: () => 1;\nexport default one;\n";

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

const told = (kind: ProblemKind, what: string): string => {
  const { description, docsUrl } = problemKindInfo[kind];
  return `${what}: ${description} ${docsUrl}`;
};

/** @hime5 vpa-attw.test.attw-check.fine */
const FINE: Files = {
  ...packageIn(
    "typed",
    { exports: { ".": MODERN }, scripts: { prepack: "exit 1", prepare: "exit 1" } },
    TYPED_SCRIPT,
  ),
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
  deepStrictEqual(outcome, { packages: 4, findings: [] });
});

/** @hime5 vpa-attw.test.attw-check.untyped */
const UNTYPED = packageIn("untyped", { exports: { ".": MODERN } }, SCRIPT);

/** @hime5 vpa-attw.test.attw-check.untyped-said */
const UNTYPED_SAID = [
  told("UntypedResolution", 'untyped/package.json: entry point "." (node16-esm, bundler)'),
];

/** @hime5 vpa-attw.test.attw-check.broken */
const BROKEN: Files = {
  ...UNTYPED,
  ...packageIn("entryless", {}, TYPED_SCRIPT),
  ...packageIn(
    "imports-nothing",
    { exports: { ".": MODERN }, publishConfig: { access: "public" } },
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
  deepStrictEqual({ packages: outcome.packages }, { packages: 5 });
  deepStrictEqual(saidIn(outcome), [
    told("NoResolution", 'entryless/package.json: entry point "." (node16-esm, bundler)'),
    told(
      "InternalResolutionError",
      'imports-nothing/dist/index.d.mts: "./gone.js" in dist/index.d.mts:1:15 (node16-esm, bundler)',
    ),
    told(
      "InternalResolutionError",
      'imports-nothing/dist/index.d.mts: "./lost.js" in dist/index.d.mts:2:15 (node16-esm, bundler)',
    ),
    told(
      "FallbackCondition",
      'partly-typed/package.json: entry point "./other" (node16-esm, bundler)',
    ),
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
  const [unreadable] = pipe(
    outcome.findings,
    Arr.filter(({ file }) => file === "unreadable/package.json"),
    Arr.map(({ rule }) => rule),
  );
  deepStrictEqual(
    { packages: outcome.packages, unreadable, others },
    { packages: 2, unreadable: "attw/unreadable-manifest", others: UNTYPED_SAID },
  );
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
      told(
        "FalseESM",
        "only-required/dist/index.d.mts: dist/index.d.mts for dist/index.cjs (node16-cjs)",
      ),
      told("CJSResolvesToESM", 'untyped/package.json: entry point "." (node16-cjs)'),
      told(
        "UntypedResolution",
        'untyped/package.json: entry point "." (node16-cjs, node16-esm, bundler)',
      ),
    ],
    [
      told("NoResolution", 'only-required/package.json: entry point "." (node10)'),
      told("NoResolution", 'untyped/package.json: entry point "." (node10)'),
      told("CJSResolvesToESM", 'untyped/package.json: entry point "." (node16-cjs)'),
      told("UntypedResolution", 'untyped/package.json: entry point "." (node16-cjs, node16-esm)'),
    ],
  ]);
});

/** @hime5 vpa-attw.test.attw-check.example */
interface Example {
  readonly exports: Manifest[string];
  readonly files: Files;
  readonly what: string;
  readonly place: Pick<Finding, "column" | "file" | "length" | "line">;
}

/** @hime5 vpa-attw.test.attw-check.examples */
const EXAMPLES: Readonly<Record<ProblemKind, Example>> = {
  NoResolution: {
    exports: "./dist/gone.mjs",
    files: SCRIPT,
    what: 'entry point "." (node16-cjs, node16-esm, bundler)',
    place: { file: "package.json" },
  },
  UntypedResolution: {
    exports: MODERN,
    files: SCRIPT,
    what: 'entry point "." (node16-cjs, node16-esm, bundler)',
    place: { file: "package.json" },
  },
  CJSResolvesToESM: {
    exports: MODERN,
    files: TYPED_SCRIPT,
    what: 'entry point "." (node16-cjs)',
    place: { file: "package.json" },
  },
  FallbackCondition: {
    exports: { types: "./dist/gone.d.mts", default: "./dist/index.mjs" },
    files: TYPED_SCRIPT,
    what: 'entry point "." (node16-cjs, node16-esm, bundler)',
    place: { file: "package.json" },
  },
  FalseESM: {
    exports: { types: "./dist/index.d.mts", default: "./dist/index.cjs" },
    files: { ...TYPED_SCRIPT, "dist/index.cjs": "exports.one = 1;\n" },
    what: "dist/index.d.mts for dist/index.cjs (node16-cjs, node16-esm)",
    place: { file: "dist/index.d.mts" },
  },
  FalseCJS: {
    exports: { types: "./dist/index.d.cts", default: "./dist/index.mjs" },
    files: { ...SCRIPT, "dist/index.d.cts": "export declare const one: 1;\n" },
    what: "dist/index.d.cts for dist/index.mjs (node16-cjs, node16-esm)",
    place: { file: "dist/index.d.cts" },
  },
  NamedExports: {
    exports: CLASSIC,
    files: {
      "dist/index.cjs": "module.exports = ((made) => made)({ one: 1, two: 2 });\n",
      "dist/index.d.cts": "export declare const one: 1;\nexport declare const two: 2;\n",
    },
    what: "one, two in dist/index.d.cts for dist/index.cjs (node16-esm)",
    place: { file: "dist/index.d.cts" },
  },
  FalseExportDefault: {
    exports: CLASSIC,
    files: { "dist/index.cjs": "module.exports = () => 1;\n", "dist/index.d.cts": DEFAULT_TYPE },
    what: "dist/index.d.cts for dist/index.cjs (node16-cjs, node16-esm, bundler)",
    place: { file: "dist/index.d.cts" },
  },
  MissingExportEquals: {
    exports: CLASSIC,
    files: {
      "dist/index.cjs":
        "const one = () => 1;\nmodule.exports = one;\nmodule.exports.default = one;\n",
      "dist/index.d.cts": DEFAULT_TYPE,
    },
    what: "dist/index.d.cts for dist/index.cjs (node16-cjs, node16-esm, bundler)",
    place: { file: "dist/index.d.cts" },
  },
  InternalResolutionError: {
    exports: MODERN,
    files: {
      ...SCRIPT,
      "dist/index.d.mts":
        '\uFEFFexport declare const one: 1;\r\n/* 日本 😀 */ export * from "./gone.js";\r\n',
    },
    what: '"./gone.js" in dist/index.d.mts:2:27 (node16-cjs, node16-esm, bundler)',
    place: { file: "dist/index.d.mts", line: 2, column: 27, length: 11 },
  },
  UnexpectedModuleSyntax: {
    exports: CLASSIC,
    files: {
      "dist/index.cjs": '"use strict";\nexport const one = 1;\n',
      "dist/index.d.cts": "export declare const one: 1;\n",
    },
    what: "dist/index.cjs:2:1 (node16-cjs, node16-esm)",
    place: { file: "dist/index.cjs", line: 2, column: 1, length: 21 },
  },
  CJSOnlyExportsDefault: {
    exports: CLASSIC,
    files: {
      "dist/index.cjs":
        'Object.defineProperty(exports, "__esModule", { value: true });\nexports.default = () => 1;\n',
      "dist/index.d.cts": DEFAULT_TYPE,
    },
    what: "dist/index.cjs:2:1 (node16-esm, bundler)",
    place: { file: "dist/index.cjs", line: 2, column: 1, length: 15 },
  },
};

/** @hime5 vpa-attw.test.attw-check.example-files */
const EXAMPLE_FILES: Files = pipe(
  Rec.toEntries(EXAMPLES),
  Arr.flatMap(([kind, { exports, files }]) => Rec.toEntries(packageIn(kind, { exports }, files))),
  Rec.fromEntries,
);

const exampleFinding = (kind: ProblemKind, { what, place }: Example): Finding => ({
  ...place,
  rule: `attw/${kind}`,
  file: `${kind}/${place.file}`,
  message: told(kind, what),
});

/** @hime5 vpa-attw.test.attw-check.tells-every-kind */
const tellsEveryKind = Effect.gen(function* tellsEveryKind() {
  const root = yield* repositoryWith(EXAMPLE_FILES, { ignoreResolutions: ["node10"] });
  const { findings } = yield* checked(root);
  const found = pipe(
    EXAMPLES,
    Rec.map((_example, kind) =>
      pipe(
        findings,
        Arr.filter(({ rule, file }) => rule === `attw/${kind}` && Str.startsWith(`${kind}/`)(file)),
      ),
    ),
  );
  deepStrictEqual(
    found,
    pipe(
      EXAMPLES,
      Rec.map((example, kind) => [exampleFinding(kind, example)]),
    ),
  );
});

/** @hime5 vpa-attw.test.attw-check.follows-arguments */
const followsArguments = Effect.gen(function* followsArguments() {
  const root = yield* repositoryWith({ ...FINE, ...UNTYPED });
  const typed = yield* checked(root, ["typed"]);
  const untyped = yield* checked(root, ["typed", "untyped/package.json"]);
  deepStrictEqual(typed, { packages: 1, findings: [] });
  deepStrictEqual(
    { packages: untyped.packages, said: saidIn(untyped) },
    { packages: 2, said: UNTYPED_SAID },
  );
});

/** @hime5 vpa-attw.test.attw-check.refuses-other-paths */
const refusesOtherPaths = Effect.gen(function* refusesOtherPaths() {
  const root = yield* repositoryWith(FINE);
  const given = ["typed", "gone", "typed/dist", "package.json"];
  const { message } = yield* Effect.flip(checked(root, given));
  deepStrictEqual(Str.split(message, "\n"), [
    "渡したパスに検査するファイルが無い",
    "  gone に当たるファイルが Git の一覧に無い",
    "  typed/dist は attw の対象ではない",
    "  package.json は attw の対象ではない",
  ]);
});

/** @hime5 vpa-attw.test.attw-check.refuses-own-file */
const refusesOwnFile = Effect.gen(function* refusesOwnFile() {
  const root = yield* repositoryWith({ ...FINE, "typed/.attw.json": "{}\n" });
  const { message } = yield* Effect.flip(checked(root));
  deepStrictEqual(Str.split(message, "\n"), [
    "vite.config.ts の外に設定がある。必要なものを vite.config.ts の attw に移して消す",
    "  typed/.attw.json",
  ]);
});

/** @hime5 vpa-attw.test.attw-check.refuses-to-fix */
const refusesToFix = Effect.gen(function* refusesToFix() {
  const root = yield* repositoryWith(FINE);
  const { message } = yield* Effect.flip(fixTool(attw(), root));
  deepStrictEqual(message, "指摘を直す機能は無い");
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

const isPacking = (command: ChildProcess.Command): command is ChildProcess.StandardCommand =>
  ChildProcess.isStandardCommand(command) && command.command === "vp";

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
      Option.liftPredicate(command, isPacking).pipe(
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

/** @hime5 vpa-attw.test.attw-check.imports-nothing */
const IMPORTS_NOTHING: Files = { ...SCRIPT, "dist/index.d.mts": 'export * from "./gone.js";\n' };

/** @hime5 vpa-attw.test.attw-check.packed-from */
const packedFromAnotherDirectory = Effect.gen(function* packedFromAnotherDirectory() {
  const root = yield* repositoryWith({
    ...packageIn("built", { publishConfig: { directory: "./out/" } }, {}),
    ...packageIn("built/out", TYPED_EXPORTS, IMPORTS_NOTHING),
  });
  const { findings } = yield* checked(root, ["built/package.json"]);
  deepStrictEqual(findings, [
    {
      rule: "attw/InternalResolutionError",
      file: "built/out/dist/index.d.mts",
      line: 1,
      column: 15,
      length: 11,
      message: told(
        "InternalResolutionError",
        '"./gone.js" in dist/index.d.mts:1:15 (node16-esm, bundler)',
      ),
    },
  ]);
});

const changingAfterPacking = (
  root: string,
  change: Change,
): Effect.Effect<Outcome, Failure, FixtureServices> =>
  Effect.gen(function* changing() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const changingSpawner = ChildProcessSpawner.make((command) =>
      spawner.spawn(command).pipe(
        Effect.map((handle) =>
          ChildProcessSpawner.makeHandle({
            ...handle,
            exitCode: handle.exitCode.pipe(
              Effect.tap(() =>
                Effect.when(Effect.orDie(change), Effect.succeed(isPacking(command))),
              ),
            ),
          }),
        ),
      ),
    );
    return yield* checked(root).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, changingSpawner),
    );
  });

/** @hime5 vpa-attw.test.attw-check.points-at-the-manifest */
const pointsAtTheManifest = Effect.gen(function* pointsAtTheManifest() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const outcomes = yield* Effect.forEach(
    [
      (file: string): Change => fs.writeFileString(file, "export {};\n"),
      (file: string): Change => fs.remove(file),
    ],
    (change) =>
      repositoryWith(packageIn("changed", TYPED_EXPORTS, IMPORTS_NOTHING)).pipe(
        Effect.flatMap((root) =>
          changingAfterPacking(root, change(path.join(root, "changed/dist/index.d.mts"))),
        ),
      ),
    { concurrency: "unbounded" },
  );
  const expected = [
    {
      rule: "attw/InternalResolutionError",
      file: "changed/package.json",
      message: told(
        "InternalResolutionError",
        '"./gone.js" in dist/index.d.mts:1:15 (node16-esm, bundler)',
      ),
    },
  ];
  deepStrictEqual(
    pipe(
      outcomes,
      Arr.map(({ findings }) => findings),
    ),
    [expected, expected],
  );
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

  it.effect("checks the packages that the given paths lead to", () => followsArguments, TIMEOUT);

  it.effect("names every given path that leads to no package to check", () => refusesOtherPaths);

  it.effect("refuses the config file that the attw command reads", () => refusesOwnFile);

  it.effect("refuses to fix", () => refusesToFix);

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

layer(nodeLayer)("a finding of attwCheck", (it) => {
  it.effect(
    "tells for every kind of problem where it is and what is wrong",
    () => tellsEveryKind,
    TIMEOUT,
  );

  it.effect(
    "points at the file on disk when the package is packed from another directory",
    () => packedFromAnotherDirectory,
    TIMEOUT,
  );

  it.effect(
    "points at the manifest when the disk no longer holds the file that was packed",
    () => pointsAtTheManifest,
    TIMEOUT,
  );
});
