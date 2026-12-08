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
  Ref,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import { directoryWith, lines, tarGzArchive } from "#/fixture.test.support.ts";

import { SkillCacheDirectory } from "./cache.ts";
import { installSkills } from "./install-skills.ts";

/** Services the fixtures need to create directories and run the installer. */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** Errors the installer can fail with. */
type InstallFailure = Effect.Error<ReturnType<typeof installSkills>>;

/**
 * Outcome of an install: how many skills were linked, nothing when there is no skills section, or
 * the failure.
 */
type InstallExit = Exit.Exit<Option.Option<number>, InstallFailure>;

/**
 * Length of a full git commit hash.
 * @hime5 vite-plus-adopt.test.install-skills.sha-length
 */
const SHA_LENGTH = 40;

/**
 * Fake commit the fixtures pin the skills repository to.
 * @hime5 vite-plus-adopt.test.install-skills.commit
 */
const COMMIT = Str.repeat(SHA_LENGTH)("a");

/**
 * Top directory of the downloaded archive, named after the repository and commit as GitHub names
 * it.
 * @hime5 vite-plus-adopt.test.install-skills.top
 */
const TOP = `skills-${COMMIT}`;

/**
 * Count before any download request is made.
 * @hime5 vite-plus-adopt.test.install-skills.none
 */
const NONE = 0;

/**
 * Single skill or download request.
 * @hime5 vite-plus-adopt.test.install-skills.one
 */
const ONE = 1;

/**
 * Pair of skills or download requests.
 * @hime5 vite-plus-adopt.test.install-skills.two
 */
const TWO = 2;

/**
 * File mode that lets everyone read and run a cached file but nobody write it.
 * @hime5 vite-plus-adopt.test.install-skills.read-only-executable
 */
const READ_ONLY_EXECUTABLE = 0o555;

/**
 * Divisor that keeps only the permission bits of a file mode.
 * @hime5 vite-plus-adopt.test.install-skills.permissions
 */
const PERMISSIONS = 0o1000;

/**
 * HTTP status of a download that fails for now and should be retried.
 * @hime5 vite-plus-adopt.test.install-skills.unavailable
 */
const UNAVAILABLE = 503;

/** Writes a SKILL.md with frontmatter naming the skill. */
const skill = (name: string): string =>
  lines("---", `name: ${name}`, "description: x", "---", `# ${name}`);

/**
 * Files of the downloaded skills archive, with nested, renamed and second-root skills.
 * @hime5 vite-plus-adopt.test.install-skills.archive
 */
const ARCHIVE = {
  [`${TOP}/skills/alpha/SKILL.md`]: skill("alpha"),
  [`${TOP}/skills/alpha/references/notes.md`]: "notes\n",
  [`${TOP}/skills/alpha/examples/inner/SKILL.md`]: skill("inner"),
  [`${TOP}/skills/renamed/SKILL.md`]: skill("beta"),
  [`${TOP}/other/gamma/SKILL.md`]: skill("gamma"),
};

/** Writes a vite config pinning the remote skills repository with the given selection. */
const configWith = (skills: string): string =>
  lines(
    "export default {",
    `  skills: { "owner/skills": { commit: "${COMMIT}", ${skills} } },`,
    "};",
  );

/** Fixture repository, cache folder and request counter of one install. */
interface Run {
  readonly root: string;
  readonly cache: string;
  readonly requests: Ref.Ref<number>;
}

/** Creates a fixture repository with the given config and files and an empty cache. */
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

/** Fake HTTP client that answers every download with the archive and counts requests. */
const respondWith =
  (requests: Ref.Ref<number>, archive: Uint8Array) =>
  (
    request: HttpClientRequest.HttpClientRequest,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
    const body = new Response(new Uint8Array(archive));
    const response = HttpClientResponse.fromWeb(request, body);
    return Ref.update(requests, (count) => count + ONE).pipe(Effect.as(response));
  };

/**
 * Fake HTTP client that fails the first download as unavailable and answers later ones with the
 * archive.
 */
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

/**
 * Runs the installer on a fixture with a fake download and an empty environment, capturing its
 * exit.
 */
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

/** Lists the entries of the skills folder of a fixture, sorted. */
const linkedNames = (
  root: string,
): Effect.Effect<readonly string[], PlatformError.PlatformError, FixtureServices> =>
  Effect.gen(function* readLinked() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const names = yield* fs.readDirectory(path.join(root, ".agents", "skills"));
    return Arr.sort(names, Str.Order);
  });

/**
 * Case where the named skills from one root are linked into the skills folder.
 * @hime5 vite-plus-adopt.test.install-skills.installs-selected-skills
 */
const installsSelectedSkills = Effect.gen(function* installsSelectedSkills() {
  const run = yield* prepare(configWith('root: "skills", skills: ["alpha", "beta"]'));
  const exit = yield* install(run);
  deepStrictEqual(exit, Exit.succeed(Option.some(TWO)));
  const names = yield* linkedNames(run.root);
  deepStrictEqual(names, [".gitkeep", "alpha", "beta"]);
});

/**
 * Case where linked skills point into the cache and their files cannot be written.
 * @hime5 vite-plus-adopt.test.install-skills.links-read-only-cached-files
 */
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

/**
 * Case where selecting all takes every top-level skill of a root and not skills nested inside them.
 * @hime5 vite-plus-adopt.test.install-skills.all-takes-every-outermost-skill
 */
const allTakesEveryOutermostSkill = Effect.gen(function* allTakesEveryOutermostSkill() {
  const run = yield* prepare(configWith('root: "skills", skills: "all"'));
  yield* install(run);
  const names = yield* linkedNames(run.root);
  deepStrictEqual(names, [".gitkeep", "alpha", "beta"]);
});

/**
 * Case where selecting all with several roots takes the skills under each of them.
 * @hime5 vite-plus-adopt.test.install-skills.all-takes-every-skill-under-each-root
 */
const allTakesEverySkillUnderEachRoot = Effect.gen(function* allTakesEverySkillUnderEachRoot() {
  const run = yield* prepare(configWith('root: ["skills", "other"], skills: "all"'));
  yield* install(run);
  const names = yield* linkedNames(run.root);
  deepStrictEqual(names, [".gitkeep", "alpha", "beta", "gamma"]);
});

/**
 * Case where a second install of the same commit reads the cache instead of downloading again.
 * @hime5 vite-plus-adopt.test.install-skills.reuses-the-cache
 */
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

/**
 * Case where links to skills no longer selected are removed on the next install.
 * @hime5 vite-plus-adopt.test.install-skills.replaces-undeclared-links
 */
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

/**
 * Case where naming a missing skill fails with the list of available ones.
 * @hime5 vite-plus-adopt.test.install-skills.fails-on-an-unknown-name
 */
const failsOnAnUnknownName = Effect.gen(function* failsOnAnUnknownName() {
  const run = yield* prepare(configWith('root: "skills", skills: ["missing"]'));
  const exit = yield* install(run);
  const listsAvailable = pipe(
    Exit.findErrorOption(exit),
    Option.exists(({ message }) => Str.includes("It has: alpha, beta")(message)),
  );
  assertTrue(listsAvailable);
});

/**
 * Repository files holding a local skill folder next to a stray note.
 * @hime5 vite-plus-adopt.test.install-skills.local-files
 */
const LOCAL_FILES = {
  "docs/skills/delta/SKILL.md": skill("delta"),
  "docs/skills/notes.md": "not a skill\n",
};

/** Writes a vite config with a remote skills repository and a local folder of skills. */
const localConfig = (source: string): string =>
  lines(
    "export default {",
    "  skills: {",
    `    "owner/skills": { commit: "${COMMIT}", root: "skills", skills: ["alpha"] },`,
    `    "./docs/skills": ${source},`,
    "  },",
    "};",
  );

/**
 * Case where skills from a local folder are linked by relative path next to remote ones.
 * @hime5 vite-plus-adopt.test.install-skills.links-local-folders
 */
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

/**
 * Case where pinning a commit on a local folder fails, since a local folder has no commit.
 * @hime5 vite-plus-adopt.test.install-skills.rejects-a-commit-on-a-local-folder
 */
const rejectsACommitOnALocalFolder = Effect.gen(function* rejectsACommitOnALocalFolder() {
  const run = yield* prepare(localConfig(`{ commit: "${COMMIT}", skills: "all" }`), LOCAL_FILES);
  const exit = yield* install(run);
  const saysNoCommit = pipe(
    Exit.findErrorOption(exit),
    Option.exists(({ message }) => Str.includes("takes no commit")(message)),
  );
  assertTrue(saysNoCommit);
});

/**
 * Case where a download answered as unavailable is retried and then succeeds.
 * @hime5 vite-plus-adopt.test.install-skills.retries-an-unavailable-download
 */
const retriesAnUnavailableDownload = Effect.gen(function* retriesAnUnavailableDownload() {
  const run = yield* prepare(configWith('root: "skills", skills: ["alpha"]'));
  const exit = yield* install(run, respondUnavailableFirst);
  deepStrictEqual(exit, Exit.succeed(Option.some(ONE)));
  const requests = yield* Ref.get(run.requests);
  strictEqual(requests, TWO);
});

/**
 * Case where a config without a skills section installs nothing and downloads nothing.
 * @hime5 vite-plus-adopt.test.install-skills.does-nothing-without-a-section
 */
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
