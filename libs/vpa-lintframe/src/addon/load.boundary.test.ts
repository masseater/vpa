import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str, pipe } from "effect";
import type { PlatformError, Scope } from "effect";

import manifest from "#package.json" with { type: "json" };

import { addonFileOf, callAddon, exposes, loadAddon, platformTarget } from "./index.ts";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.test.load.fixture-services */
type FixtureServices = FileSystem.FileSystem | Path.Path | Scope.Scope;

/** @hime5 vpa-lintframe.test.load.counter */
interface Counter {
  readonly count: (text: string) => number;
}

/** @hime5 vpa-lintframe.test.load.package */
const PACKAGE = "@scope/counter";

/** @hime5 vpa-lintframe.test.load.in-package */
const IN_PACKAGE = `${PACKAGE}/native/${addonFileOf("counter")}`;

/** @hime5 vpa-lintframe.test.load.platform-package */
const PLATFORM_PACKAGE = `${PACKAGE}-${platformTarget()}`;

/** @hime5 vpa-lintframe.test.load.platform-manifest */
const PLATFORM_MANIFEST = '{ "main": "counter.cjs" }\n';

/** @hime5 vpa-lintframe.test.load.no-addon */
const NO_ADDON = "not a shared library\n";

const isCounter = exposes<Counter>(["count"]);

const sourceOf = (version: string): string =>
  `module.exports = {
  vpaLintframeVersion: () => "${version}",
  recordSpans: () => {},
  takeSpans: () => '{"spans":[],"events":[]}',
  count: (text) => {
    if (text === "") throw new Error("nothing to count");
    return text.length;
  },
};
`;

/** @hime5 vpa-lintframe.test.load.files */
type Files = Readonly<Record<string, string>>;

const installed = (
  files: Files,
): Effect.Effect<string, PlatformError.PlatformError, FixtureServices> =>
  Effect.gen(function* install() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const made = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-lintframe-" });
    const root = yield* fs.realPath(made);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, text]) => {
        const target = path.join(root, "node_modules", file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1, discard: true },
    );
    return root;
  });

const counted = (root: string, text: string): Effect.Effect<number, ToolError> =>
  callAddon({
    addon: loadAddon({
      packageName: PACKAGE,
      binary: "counter",
      from: `${root}/linter.js`,
      isAddon: isCounter,
    }),
    name: "counter",
    files: 1,
    call: (addon) => addon.count(text),
  });

const outcomeOf = (
  files: Files,
  text = "four",
): Effect.Effect<string, PlatformError.PlatformError, FixtureServices> =>
  Effect.gen(function* outcome() {
    const root = yield* installed(files);
    const told = yield* counted(root, text).pipe(
      Effect.match({ onFailure: ({ message }) => message, onSuccess: String }),
    );
    return Str.replaceAll(`${root}/node_modules/`, "")(told);
  });

const firstLine = (text: string): string => pipe(Str.split(text, "\n"), Arr.headNonEmpty);

const platformPackage = (source: string): Files => ({
  [`${PLATFORM_PACKAGE}/package.json`]: PLATFORM_MANIFEST,
  [`${PLATFORM_PACKAGE}/counter.cjs`]: source,
});

/** @hime5 vpa-lintframe.test.load.calls-the-platform-package */
const callsThePlatformPackage = Effect.gen(function* callsThePlatformPackage() {
  const files = platformPackage(sourceOf(manifest.version));
  const answered = yield* outcomeOf(files);
  const failed = yield* outcomeOf(files, "");
  deepStrictEqual([answered, failed], ["4", "アドオンが失敗した: Error: nothing to count"]);
});

/** @hime5 vpa-lintframe.test.load.shows-the-broken-file */
const showsTheBrokenFile = Effect.gen(function* showsTheBrokenFile() {
  const broken = yield* outcomeOf({
    [`${PACKAGE}/package.json`]: "{}\n",
    [IN_PACKAGE]: NO_ADDON,
    ...platformPackage(sourceOf(manifest.version)),
  });
  deepStrictEqual(Str.startsWith(`${IN_PACKAGE} を読み込めない: Error: `)(firstLine(broken)), true);
});

/** @hime5 vpa-lintframe.test.load.tells-why-it-is-not-found */
const tellsWhyItIsNotFound = Effect.gen(function* tellsWhyItIsNotFound() {
  const missing = yield* outcomeOf({});
  const hidden = yield* outcomeOf({
    [`${PACKAGE}/package.json`]: '{ "exports": { ".": "./index.js" } }\n',
    [IN_PACKAGE]: NO_ADDON,
    [`${PLATFORM_PACKAGE}/package.json`]: "{ broken",
  });
  deepStrictEqual(
    [Str.split(missing, "\n"), Str.split(hidden, "\n")],
    [
      [
        "アドオンが無い。探した所",
        `  ${IN_PACKAGE}: Cannot find module '${IN_PACKAGE}'`,
        `  ${PLATFORM_PACKAGE}: Cannot find module '${PLATFORM_PACKAGE}'`,
      ],
      [
        "アドオンが無い。探した所",
        `  ${IN_PACKAGE}: Package subpath './native/${addonFileOf("counter")}' is not defined by "exports" in ${PACKAGE}/package.json`,
        `  ${PLATFORM_PACKAGE}: Invalid package config ${PLATFORM_PACKAGE}/package.json.`,
      ],
    ],
  );
});

/** @hime5 vpa-lintframe.test.load.tells-what-is-wrong */
const tellsWhatIsWrong = Effect.gen(function* tellsWhatIsWrong() {
  const old = yield* outcomeOf(platformPackage(sourceOf("0.0.1")));
  const other = yield* outcomeOf(platformPackage("module.exports = { count: () => 0 };\n"));
  deepStrictEqual(
    [old, other],
    [
      `${PLATFORM_PACKAGE}/counter.cjs は vpa-lintframe 0.0.1 で作ってあり、${manifest.version} と合わない。作り直す`,
      `${PLATFORM_PACKAGE}/counter.cjs は counter のアドオンではない: count`,
    ],
  );
});

layer(fixtureLayer)("the addon of a linter", (it) => {
  it.effect("is loaded from the platform package, and its failure is told", () =>
    Effect.scoped(callsThePlatformPackage),
  );

  it.effect("tells that the file in the package is broken, and does not look further", () =>
    Effect.scoped(showsTheBrokenFile),
  );

  it.effect("tells where it looked, and why it found nothing there", () =>
    Effect.scoped(tellsWhyItIsNotFound),
  );

  it.effect("tells the version that made it or what it exports instead", () =>
    Effect.scoped(tellsWhatIsWrong),
  );
});
