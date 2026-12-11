import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Exit,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Ref,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";
import { Tar } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import { SkillCacheDirectory } from "./cache.ts";
import { installSkills } from "./install-skills.ts";

/** @hime5 vite-plus-adopt.test.install-skills.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

const tarGzArchive = (files: Readonly<Record<string, string>>): Effect.Effect<Uint8Array> =>
  Stream.fromIterable(
    Arr.map(Rec.toEntries(files), ([name, source]) => Tar.file(name, source, { mode: 0o755 })),
  ).pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    Stream.mkUint8Array,
    Effect.flatMap((tar) =>
      Effect.promise(() =>
        new Response(new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"))).bytes(),
      ),
    ),
    Effect.orDie,
  );

type InstallFailure = Effect.Error<ReturnType<typeof installSkills>>;

/** @hime5 vite-plus-adopt.test.install-skills.install-exit */
type InstallExit = Exit.Exit<Option.Option<number>, InstallFailure>;

/** @hime5 vite-plus-adopt.test.install-skills.sha-length */
const SHA_LENGTH = 40;

/** @hime5 vite-plus-adopt.test.install-skills.commit */
const COMMIT = Str.repeat(SHA_LENGTH)("a");

/** @hime5 vite-plus-adopt.test.install-skills.top */
const TOP = `skills-${COMMIT}`;

/** @hime5 vite-plus-adopt.test.install-skills.none */
const NONE = 0;

/** @hime5 vite-plus-adopt.test.install-skills.one */
const ONE = 1;

/** @hime5 vite-plus-adopt.test.install-skills.two */
const TWO = 2;

/** @hime5 vite-plus-adopt.test.install-skills.read-only-executable */
const READ_ONLY_EXECUTABLE = 0o555;

/** @hime5 vite-plus-adopt.test.install-skills.permissions */
const PERMISSIONS = 0o1000;

/** @hime5 vite-plus-adopt.test.install-skills.unavailable */
const UNAVAILABLE = 503;

const skill = (name: string): string =>
  lines("---", `name: ${name}`, "description: x", "---", `# ${name}`);

/** @hime5 vite-plus-adopt.test.install-skills.archive */
const ARCHIVE = {
  [`${TOP}/skills/alpha/SKILL.md`]: skill("alpha"),
  [`${TOP}/skills/alpha/references/notes.md`]: "notes\n",
  [`${TOP}/skills/alpha/examples/inner/SKILL.md`]: skill("inner"),
  [`${TOP}/skills/renamed/SKILL.md`]: skill("beta"),
  [`${TOP}/other/gamma/SKILL.md`]: skill("gamma"),
};

const configWith = (skills: string): string =>
  lines(
    "export default {",
    `  skills: { "owner/skills": { commit: "${COMMIT}", ${skills} } },`,
    "};",
  );

/** @hime5 vite-plus-adopt.test.install-skills.run */
interface Run {
  readonly root: string;
  readonly cache: string;
  readonly requests: Ref.Ref<number>;
}

const prepare = (
  config: string,
  files: Readonly<Record<string, string>> = {},
): Effect.Effect<Run, never, FixtureServices> =>
  Effect.gen(function* prepareRun() {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* directoryWith({
      ...files,
      "vite.config.ts": config,
      ".agents/skills/.gitkeep": "",
    });
    const cache = yield* fs
      .makeTempDirectoryScoped({ prefix: "vpa-skill-cache-" })
      .pipe(Effect.orDie);
    const requests = yield* Ref.make(NONE);
    return { root, cache, requests };
  });

const respondWith =
  (requests: Ref.Ref<number>, archive: Uint8Array) =>
  (
    request: HttpClientRequest.HttpClientRequest,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
    const body = new Response(new Uint8Array(archive));
    const response = HttpClientResponse.fromWeb(request, body);
    return Ref.update(requests, (count) => count + ONE).pipe(Effect.as(response));
  };

const respondUnavailableFirst =
  (requests: Ref.Ref<number>, archive: Uint8Array) =>
  (
    request: HttpClientRequest.HttpClientRequest,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse> =>
    Effect.gen(function* respondAfterOutage() {
      const earlier = yield* Ref.getAndUpdate(requests, (count) => count + ONE);
      if (earlier === NONE) {
        return HttpClientResponse.fromWeb(request, new Response("", { status: UNAVAILABLE }));
      }
      return HttpClientResponse.fromWeb(request, new Response(new Uint8Array(archive)));
    });

const install = (
  { root, cache, requests }: Run,
  respond: typeof respondWith = respondWith,
): Effect.Effect<InstallExit, never, FixtureServices> =>
  Effect.gen(function* runInstall() {
    const archive = yield* tarGzArchive(ARCHIVE);
    const client = HttpClient.make(respond(requests, archive));
    return yield* installSkills(root).pipe(
      Effect.provideService(HttpClient.HttpClient, client),
      Effect.provideService(SkillCacheDirectory, Option.some(cache)),
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({})),
      Effect.exit,
    );
  });

const linkedNames = (
  root: string,
): Effect.Effect<readonly string[], PlatformError.PlatformError, FixtureServices> =>
  Effect.gen(function* readLinked() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const names = yield* fs.readDirectory(path.join(root, ".agents", "skills"));
    return Arr.sort(names, Str.Order);
  });

/** @hime5 vite-plus-adopt.test.install-skills.installs-selected-skills */
const installsSelectedSkills = Effect.gen(function* installsSelectedSkills() {
  const run = yield* prepare(configWith('root: "skills", skills: ["alpha", "beta"]'));
  const exit = yield* install(run);
  deepStrictEqual(exit, Exit.succeed(Option.some(TWO)));
  const names = yield* linkedNames(run.root);
  deepStrictEqual(names, [".gitkeep", "alpha", "beta"]);
});

/** @hime5 vite-plus-adopt.test.install-skills.links-read-only-cached-files */
const linksReadOnlyCachedFiles = Effect.gen(function* linksReadOnlyCachedFiles() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const run = yield* prepare(configWith('root: "skills", skills: ["alpha", "beta"]'));
  yield* install(run);
  const notes = path.join(run.root, ".agents", "skills", "alpha", "references", "notes.md");
  const info = yield* fs.stat(notes);
  strictEqual(info.mode % PERMISSIONS, READ_ONLY_EXECUTABLE);
  const target = yield* fs.readLink(path.join(run.root, ".agents", "skills", "beta"));
  assertTrue(Str.startsWith(run.cache)(target));
});

/** @hime5 vite-plus-adopt.test.install-skills.all-takes-every-outermost-skill */
const allTakesEveryOutermostSkill = Effect.gen(function* allTakesEveryOutermostSkill() {
  const run = yield* prepare(configWith('root: "skills", skills: "all"'));
  yield* install(run);
  const names = yield* linkedNames(run.root);
  deepStrictEqual(names, [".gitkeep", "alpha", "beta"]);
});

/** @hime5 vite-plus-adopt.test.install-skills.all-takes-every-skill-under-each-root */
const allTakesEverySkillUnderEachRoot = Effect.gen(function* allTakesEverySkillUnderEachRoot() {
  const run = yield* prepare(configWith('root: ["skills", "other"], skills: "all"'));
  yield* install(run);
  const names = yield* linkedNames(run.root);
  deepStrictEqual(names, [".gitkeep", "alpha", "beta", "gamma"]);
});

/** @hime5 vite-plus-adopt.test.install-skills.reuses-the-cache */
const reusesTheCache = Effect.gen(function* reusesTheCache() {
  const run = yield* prepare(configWith('skills: "all"'));
  yield* install(run);
  const second = yield* prepare(configWith('skills: ["gamma"]'));
  yield* install({ ...second, cache: run.cache, requests: run.requests });
  const requests = yield* Ref.get(run.requests);
  strictEqual(requests, ONE);
  const names = yield* linkedNames(second.root);
  deepStrictEqual(names, [".gitkeep", "gamma"]);
});

/** @hime5 vite-plus-adopt.test.install-skills.replaces-undeclared-links */
const replacesUndeclaredLinks = Effect.gen(function* replacesUndeclaredLinks() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const run = yield* prepare(configWith('root: "skills", skills: ["alpha", "beta"]'));
  yield* install(run);
  const narrowed = configWith('root: "skills", skills: ["beta"]');
  yield* fs.writeFileString(path.join(run.root, "vite.config.ts"), narrowed);
  yield* install(run);
  const names = yield* linkedNames(run.root);
  deepStrictEqual(names, [".gitkeep", "beta"]);
});

/** @hime5 vite-plus-adopt.test.install-skills.fails-on-an-unknown-name */
const failsOnAnUnknownName = Effect.gen(function* failsOnAnUnknownName() {
  const run = yield* prepare(configWith('root: "skills", skills: ["missing"]'));
  const exit = yield* install(run);
  const listsAvailable = pipe(
    Exit.findErrorOption(exit),
    Option.exists(({ message }) => Str.includes("It has: alpha, beta")(message)),
  );
  assertTrue(listsAvailable);
});

/** @hime5 vite-plus-adopt.test.install-skills.local-files */
const LOCAL_FILES = {
  "docs/skills/delta/SKILL.md": skill("delta"),
  "docs/skills/notes.md": "not a skill\n",
};

const localConfig = (source: string): string =>
  lines(
    "export default {",
    "  skills: {",
    `    "owner/skills": { commit: "${COMMIT}", root: "skills", skills: ["alpha"] },`,
    `    "./docs/skills": ${source},`,
    "  },",
    "};",
  );

/** @hime5 vite-plus-adopt.test.install-skills.links-local-folders */
const linksLocalFolders = Effect.gen(function* linksLocalFolders() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const run = yield* prepare(localConfig('{ skills: "all" }'), LOCAL_FILES);
  const exit = yield* install(run);
  deepStrictEqual(exit, Exit.succeed(Option.some(TWO)));
  const names = yield* linkedNames(run.root);
  deepStrictEqual(names, [".gitkeep", "alpha", "delta"]);
  const target = yield* fs.readLink(path.join(run.root, ".agents", "skills", "delta"));
  strictEqual(
    path.resolve(run.root, ".agents", "skills", target),
    path.join(run.root, "docs", "skills", "delta"),
  );
});

/** @hime5 vite-plus-adopt.test.install-skills.rejects-a-commit-on-a-local-folder */
const rejectsACommitOnALocalFolder = Effect.gen(function* rejectsACommitOnALocalFolder() {
  const run = yield* prepare(localConfig(`{ commit: "${COMMIT}", skills: "all" }`), LOCAL_FILES);
  const exit = yield* install(run);
  const saysNoCommit = pipe(
    Exit.findErrorOption(exit),
    Option.exists(({ message }) => Str.includes("takes no commit")(message)),
  );
  assertTrue(saysNoCommit);
});

/** @hime5 vite-plus-adopt.test.install-skills.retries-an-unavailable-download */
const retriesAnUnavailableDownload = Effect.gen(function* retriesAnUnavailableDownload() {
  const run = yield* prepare(configWith('root: "skills", skills: ["alpha"]'));
  const exit = yield* install(run, respondUnavailableFirst);
  deepStrictEqual(exit, Exit.succeed(Option.some(ONE)));
  const requests = yield* Ref.get(run.requests);
  strictEqual(requests, TWO);
});

/** @hime5 vite-plus-adopt.test.install-skills.does-nothing-without-a-section */
const doesNothingWithoutASection = Effect.gen(function* doesNothingWithoutASection() {
  const run = yield* prepare(lines("export default {};"));
  const exit = yield* install(run);
  deepStrictEqual(exit, Exit.succeed(Option.none()));
  const requests = yield* Ref.get(run.requests);
  strictEqual(requests, NONE);
});

layer(fixtureLayer)("installing skills", (it) => {
  it.effect("links the selected skills from the cache into .agents/skills", () =>
    Effect.scoped(installsSelectedSkills),
  );

  it.effect("links read-only files in the cache", () => Effect.scoped(linksReadOnlyCachedFiles));

  it.effect("takes every outermost skill under root for all", () =>
    Effect.scoped(allTakesEveryOutermostSkill),
  );

  it.effect("reuses cached skills without downloading again", () => Effect.scoped(reusesTheCache));

  it.effect("removes links that are no longer declared", () =>
    Effect.scoped(replacesUndeclaredLinks),
  );

  it.effect("fails with the available names when a name is missing", () =>
    Effect.scoped(failsOnAnUnknownName),
  );

  it.effect("links skills from a folder in the repository", () => Effect.scoped(linksLocalFolders));

  it.effect("rejects a commit on a folder in the repository", () =>
    Effect.scoped(rejectsACommitOnALocalFolder),
  );

  it.effect("downloads again after GitHub answers 503", () =>
    retriesAnUnavailableDownload.pipe(Effect.scoped, TestClock.withLive),
  );

  it.effect("does nothing without a skills section", () =>
    Effect.scoped(doesNothingWithoutASection),
  );
});

layer(fixtureLayer)("installing skills from several roots", (it) => {
  it.effect("takes the skills under every root when root lists several", () =>
    Effect.scoped(allTakesEverySkillUnderEachRoot),
  );
});
