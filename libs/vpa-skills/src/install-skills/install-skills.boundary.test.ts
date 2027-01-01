import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Ref,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Layer, Scope } from "effect";
import { Tar } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import type { Settings } from "#/settings.ts";

import { installSkills } from "./index.ts";

/** @hime5 vpa-skills.test.install-skills.fixture-services */
type FixtureServices = Layer.Success<typeof fixtureLayer> | Scope.Scope;

/** @hime5 vpa-skills.test.install-skills.world */
interface World {
  readonly root: string;
  readonly cache: string;
  readonly requests: Ref.Ref<readonly string[]>;
}

/** @hime5 vpa-skills.test.install-skills.answers */
type Answers = Readonly<Record<string, () => Response>>;

/** @hime5 vpa-skills.test.install-skills.outcome */
interface Outcome {
  readonly count: number;
  readonly messages: readonly string[];
}

/** @hime5 vpa-skills.test.install-skills.commit-length */
const COMMIT_LENGTH = 40;

const commitOf = (digit: string): string => Str.repeat(COMMIT_LENGTH)(digit);

/** @hime5 vpa-skills.test.install-skills.commit */
const COMMIT = commitOf("a");

/** @hime5 vpa-skills.test.install-skills.not-found */
const NOT_FOUND = 404;

/** @hime5 vpa-skills.test.install-skills.unavailable */
const UNAVAILABLE = 503;

/** @hime5 vpa-skills.test.install-skills.text-mode */
const TEXT = 0o644;

/** @hime5 vpa-skills.test.install-skills.program-mode */
const PROGRAM = 0o755;

/** @hime5 vpa-skills.test.install-skills.permissions */
const PERMISSIONS = 0o1000;

/** @hime5 vpa-skills.test.install-skills.read-only-text */
const READ_ONLY_TEXT = 0o444;

/** @hime5 vpa-skills.test.install-skills.read-only-program */
const READ_ONLY_PROGRAM = 0o555;

/** @hime5 vpa-skills.test.install-skills.nothing-done */
const NOTHING_DONE: Outcome = { count: 0, messages: [] };

const linked = (count: number): Outcome => ({ count, messages: [] });

const urlOf = (repository: string, commit: string): string =>
  `https://codeload.github.com/${repository}/tar.gz/${commit}`;

/** @hime5 vpa-skills.test.install-skills.url */
const URL_OF_SKILLS = urlOf("owner/skills", COMMIT);

const skill = (name: string, title: string = name): string =>
  `---\nname: ${name}\ndescription: x\n---\n\n# ${title}\n`;

const file = (path: string, text: string, mode: number = TEXT): Tar.Entry =>
  Tar.file(`skills-${COMMIT}/${path}`, text, { mode });

/** @hime5 vpa-skills.test.install-skills.archive */
const ARCHIVE = [
  file("README.md", "of the repository\n"),
  file("copies/alpha/SKILL.md", skill("alpha", "alpha of copies")),
  file("odd/SKILL.md", skill("../../../odd")),
  file("other/gamma/SKILL.md", skill("gamma")),
  file("skills/alpha/SKILL.md", skill("alpha", "alpha of skills")),
  file("skills/alpha/examples/inner/SKILL.md", skill("inner")),
  file("skills/alpha/references/notes.md", "notes\n"),
  file("skills/alpha/run.sh", "echo\n", PROGRAM),
  file("skills/renamed/SKILL.md", skill("beta")),
];

const zipped = (tar: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => {
  const stream = new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).bytes();
};

const answering = (entries: readonly Tar.Entry[]): Effect.Effect<() => Response> =>
  Stream.fromIterable(entries).pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    Stream.mkUint8Array,
    Effect.orDie,
    Effect.flatMap((tar) => Effect.promise(() => zipped(tar))),
    Effect.map((archive) => (): Response => new Response(new Uint8Array(archive))),
  );

/** @hime5 vpa-skills.test.install-skills.published */
const published: Effect.Effect<Answers> = answering(ARCHIVE).pipe(
  Effect.map((archive) => ({ [URL_OF_SKILLS]: archive })),
);

const choosing = (
  choice: Omit<Extract<Settings[string], { commit: string }>, "commit">,
): Settings => ({
  "owner/skills": { commit: COMMIT, ...choice },
});

/** @hime5 vpa-skills.test.install-skills.alpha-and-beta */
const ALPHA_AND_BETA = choosing({ root: "skills", skills: ["alpha", "beta"] });

/** @hime5 vpa-skills.test.install-skills.temporary-directory */
const temporaryDirectory: Effect.Effect<string, never, FixtureServices> =
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "vpa-skills-" })),
    Effect.orDie,
  );

/** @hime5 vpa-skills.test.install-skills.new-world */
const newWorld: Effect.Effect<World, never, FixtureServices> = Effect.gen(function* world() {
  const root = yield* temporaryDirectory;
  const cache = yield* temporaryDirectory;
  const requests = yield* Ref.make<readonly string[]>([]);
  return { root, cache, requests };
});

const elsewhere = (world: World): Effect.Effect<World, never, FixtureServices> =>
  temporaryDirectory.pipe(Effect.map((root) => ({ ...world, root })));

const notFound = (): Response => new Response("", { status: NOT_FOUND });

const respondWith =
  ({ requests }: World, answers: Answers) =>
  (
    request: HttpClientRequest.HttpClientRequest,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
    const answer = Option.getOrElse(Rec.get(answers, request.url), () => notFound);
    return Ref.update(requests, Arr.append(request.url)).pipe(
      Effect.map(() => HttpClientResponse.fromWeb(request, answer())),
    );
  };

const withoutGit = (
  real: ChildProcessSpawner.ChildProcessSpawner["Service"],
): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make((command) => {
    if (ChildProcess.isStandardCommand(command) && command.command === "git") {
      return real.spawn(ChildProcess.make(process.execPath, ["--eval", "process.exit(1)"]));
    }
    return real.spawn(command);
  });

const install = (
  world: World,
  settings: Settings,
  answers: Answers,
): Effect.Effect<Outcome, never, FixtureServices> => {
  const client = HttpClient.make(respondWith(world, answers));
  const variables = ConfigProvider.fromEnvRecord({ XDG_CACHE_HOME: world.cache });
  return installSkills(world.root, settings).pipe(
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.updateService(ChildProcessSpawner.ChildProcessSpawner, withoutGit),
    Effect.provideService(ConfigProvider.ConfigProvider, variables),
    Effect.match({
      onFailure: ({ message }) => ({ count: NOTHING_DONE.count, messages: [message] }),
      onSuccess: ({ count, failures }) => ({
        count,
        messages: pipe(
          failures,
          Arr.map(({ message }) => message),
        ),
      }),
    }),
  );
};

const linkOf = (
  { root }: World,
  ...names: readonly string[]
): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => path.join(root, ".agents", "skills", ...names)));

const titleIn =
  (world: World) =>
  (name: string): Effect.Effect<readonly [string, string], never, FixtureServices> =>
    Effect.gen(function* read() {
      const fs = yield* FileSystem.FileSystem;
      const markdown = yield* linkOf(world, name, "SKILL.md");
      const text = yield* fs.readFileString(markdown).pipe(Effect.orElseSucceed(() => "# nothing"));
      const title = pipe(Str.split("# ")(text), Arr.lastNonEmpty, Str.trim);
      return [name, title];
    });

const skillsIn = (
  world: World,
): Effect.Effect<Readonly<Record<string, string>>, never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const directory = yield* linkOf(world);
    const names = yield* fs.readDirectory(directory).pipe(Effect.orElseSucceed(() => []));
    const titles = yield* Effect.forEach(names, titleIn(world), { concurrency: 1 });
    return Rec.fromEntries(titles);
  });

const mentions = ({ messages }: Outcome, phrase: string): boolean =>
  pipe(messages, Arr.some(Str.includes(phrase)));

/** @hime5 vpa-skills.test.install-skills.links-the-chosen */
const linksTheChosen = Effect.gen(function* linksTheChosen() {
  const world = yield* newWorld;
  const answers = yield* published;
  const outcome = yield* install(world, ALPHA_AND_BETA, answers);
  const skills = yield* skillsIn(world);
  deepStrictEqual(outcome, linked(["alpha", "beta"].length));
  deepStrictEqual(skills, { alpha: "alpha of skills", beta: "beta" });
});

/** @hime5 vpa-skills.test.install-skills.takes-all */
const takesAll = Effect.gen(function* takesAll() {
  const world = yield* newWorld;
  const answers = yield* published;
  yield* install(world, choosing({ root: ["skills", "other"], skills: "all" }), answers);
  const skills = yield* skillsIn(world);
  deepStrictEqual(skills, { alpha: "alpha of skills", beta: "beta", gamma: "gamma" });
});

/** @hime5 vpa-skills.test.install-skills.follows-the-root */
const followsTheRoot = Effect.gen(function* followsTheRoot() {
  const world = yield* newWorld;
  const other = yield* elsewhere(world);
  const answers = yield* published;
  yield* install(world, ALPHA_AND_BETA, answers);
  yield* install(other, choosing({ root: "copies", skills: "all" }), answers);
  const skills = yield* skillsIn(other);
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual(skills, { alpha: "alpha of copies" });
  deepStrictEqual(requested, [URL_OF_SKILLS]);
});

/** @hime5 vpa-skills.test.install-skills.passes-over-other-names */
const passesOverOtherNames = Effect.gen(function* passesOverOtherNames() {
  const world = yield* newWorld;
  const answers = yield* published;
  const outcome = yield* install(world, choosing({ skills: ["gamma"] }), answers);
  const skills = yield* skillsIn(world);
  deepStrictEqual(
    { outcome, skills },
    { outcome: linked(["gamma"].length), skills: { gamma: "gamma" } },
  );
});

const refuses = (settings: Settings, phrase: string): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* refusesTheChoice() {
    const world = yield* newWorld;
    const answers = yield* published;
    const outcome = yield* install(world, settings, answers);
    const skills = yield* skillsIn(world);
    assertTrue(mentions(outcome, phrase), Arr.join(outcome.messages, "\n"));
    deepStrictEqual(skills, {});
  });

/** @hime5 vpa-skills.test.install-skills.keeps-files-as-committed */
const keepsFilesAsCommitted = Effect.gen(function* keepsFilesAsCommitted() {
  const fs = yield* FileSystem.FileSystem;
  const world = yield* newWorld;
  const answers = yield* published;
  yield* install(world, ALPHA_AND_BETA, answers);
  const notes = yield* linkOf(world, "alpha", "references", "notes.md");
  const program = yield* linkOf(world, "alpha", "run.sh");
  const files = yield* Effect.forEach([notes, program], fs.stat, { concurrency: 1 });
  const modes = pipe(
    files,
    Arr.map(({ mode }) => mode % PERMISSIONS),
  );
  deepStrictEqual(modes, [READ_ONLY_TEXT, READ_ONLY_PROGRAM]);
});

/** @hime5 vpa-skills.test.install-skills.follows-links */
const followsLinks = Effect.gen(function* followsLinks() {
  const fs = yield* FileSystem.FileSystem;
  const world = yield* newWorld;
  const archive = yield* answering([
    file("shared/style.md", "the shared style"),
    file("skills/alpha/SKILL.md", skill("alpha")),
    Tar.symlink(`skills-${COMMIT}/skills/alpha/shared`, "../../shared"),
    Tar.symlink(`skills-${COMMIT}/skills/alpha/style.md`, "shared/style.md"),
    Tar.symlink(`skills-${COMMIT}/skills/alpha/outside.md`, "../../../../outside.md"),
  ]);
  yield* install(world, choosing({ skills: ["alpha"] }), { [URL_OF_SKILLS]: archive });
  const files = yield* Effect.forEach(
    ["shared/style.md", "style.md", "outside.md"],
    (name) => linkOf(world, "alpha", name),
    { concurrency: 1 },
  );
  const texts = yield* Effect.forEach(files, (each) => Effect.option(fs.readFileString(each)), {
    concurrency: 1,
  });
  const style = Option.some("the shared style");
  deepStrictEqual(texts, [style, style, Option.none()]);
});

/** @hime5 vpa-skills.test.install-skills.keeps-nothing-that-reaches-outside */
const keepsNothingThatReachesOutside = Effect.gen(function* keepsNothingThatReachesOutside() {
  const fs = yield* FileSystem.FileSystem;
  const world = yield* newWorld;
  const archive = yield* answering([
    file("skills/alpha/SKILL.md", skill("alpha")),
    file("skills/alpha/../../../../../escaped", "written outside"),
  ]);
  const answers = { [URL_OF_SKILLS]: archive };
  const outcome = yield* install(world, choosing({ skills: "all" }), answers);
  const files = yield* fs.readDirectory(world.cache, { recursive: true });
  const kept = pipe(
    files,
    Arr.filter((name) => Str.endsWith("SKILL.md")(name) || Str.endsWith("escaped")(name)),
  );
  assertTrue(mentions(outcome, "which leads outside of it"), Arr.join(outcome.messages, "\n"));
  deepStrictEqual(kept, []);
});

/** @hime5 vpa-skills.test.install-skills.downloads-once */
const downloadsOnce = Effect.gen(function* downloadsOnce() {
  const world = yield* newWorld;
  const other = yield* elsewhere(world);
  const answers = yield* published;
  const outcomes = yield* Effect.forEach(
    [world, other],
    (each) => install(each, ALPHA_AND_BETA, answers),
    { concurrency: "unbounded" },
  ).pipe(TestClock.withLive);
  const requested = yield* Ref.get(world.requests);
  const both = linked(["alpha", "beta"].length);
  deepStrictEqual({ outcomes, requested }, { outcomes: [both, both], requested: [URL_OF_SKILLS] });
});

/** @hime5 vpa-skills.test.install-skills.asks-again */
const asksAgain = Effect.gen(function* asksAgain() {
  const world = yield* newWorld;
  const { [URL_OF_SKILLS]: archive = notFound } = yield* published;
  const remaining = [(): Response => new Response("", { status: UNAVAILABLE }), archive].values();
  const next = (): Response => {
    const { value: answer = notFound } = remaining.next();
    return answer();
  };
  const outcome = yield* install(world, ALPHA_AND_BETA, { [URL_OF_SKILLS]: next }).pipe(
    TestClock.withLive,
  );
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual(outcome, linked(["alpha", "beta"].length));
  deepStrictEqual(requested, [URL_OF_SKILLS, URL_OF_SKILLS]);
});

/** @hime5 vpa-skills.test.install-skills.whole */
const WHOLE = { alpha: "alpha of skills", beta: "beta" };

/** @hime5 vpa-skills.test.install-skills.repaired */
const REPAIRED = {
  skills: [WHOLE, WHOLE],
  requested: [URL_OF_SKILLS, URL_OF_SKILLS],
  kept: {
    commits: [`skills@${COMMIT}`, `skills@${COMMIT}.lock`],
    alpha: ["SKILL.md", "examples", "references", "run.sh"],
  },
};

/** @hime5 vpa-skills.test.install-skills.place-of-commits */
const PLACE_OF_COMMITS = ["vpa", "skills", "owner"];

const keptIn = (world: World): Effect.Effect<unknown, never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const skillFolder = yield* linkOf(world, "alpha");
    const commits = yield* fs.readDirectory(path.join(world.cache, ...PLACE_OF_COMMITS));
    const alpha = yield* fs.readDirectory(skillFolder);
    return { commits, alpha };
  }).pipe(Effect.orDie);

const repairs = (
  damage: (world: World) => Effect.Effect<void, never, FixtureServices>,
): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* repairsTheCommit() {
    const world = yield* newWorld;
    const answers = yield* published;
    const both = [world, yield* elsewhere(world)];
    yield* install(world, ALPHA_AND_BETA, answers);
    yield* damage(world);
    yield* Effect.forEach(both, (each) => install(each, ALPHA_AND_BETA, answers), {
      concurrency: "unbounded",
    }).pipe(TestClock.withLive);
    const skills = yield* Effect.forEach(both, skillsIn, { concurrency: 1 });
    const requested = yield* Ref.get(world.requests);
    const kept = yield* keptIn(world);
    deepStrictEqual({ skills, requested, kept }, REPAIRED);
  });

const emptied = (world: World): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* empty() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* linkOf(world, "alpha");
    const names = yield* fs.readDirectory(directory);
    yield* Effect.forEach(
      names,
      (name) => fs.remove(path.join(directory, name), { recursive: true }),
      { concurrency: 1 },
    );
  }).pipe(Effect.orDie);

const halfRepaired = (world: World): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* killed() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const staging = path.join(world.cache, ...PLACE_OF_COMMITS, `skills@${COMMIT}.repair`);
    const alpha = path.join(staging, "fresh", "files", "skills", "alpha");
    yield* emptied(world);
    yield* fs.makeDirectory(alpha, { recursive: true });
    yield* fs.writeFileString(path.join(alpha, "half.md"), "of a killed run");
  }).pipe(Effect.orDie);

const cutShort = (world: World): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* cut() {
    const fs = yield* FileSystem.FileSystem;
    const markdown = yield* linkOf(world, "alpha", "SKILL.md");
    yield* fs.chmod(markdown, TEXT);
    yield* fs.writeFileString(markdown, "");
  }).pipe(Effect.orDie);

const withoutIndex = (world: World): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* spoil() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* fs.readDirectory(world.cache, { recursive: true });
    const indexes = pipe(files, Arr.filter(Str.endsWith("index.json")));
    yield* Effect.forEach(indexes, (index) => fs.remove(path.join(world.cache, index)), {
      concurrency: 1,
    });
  }).pipe(Effect.orDie);

/** @hime5 vpa-skills.test.install-skills.keeps-the-others */
const keepsTheOthers = Effect.gen(function* keepsTheOthers() {
  const world = yield* newWorld;
  const answers = yield* published;
  yield* install(world, ALPHA_AND_BETA, answers);
  const outcome = yield* install(
    world,
    {
      "owner/skills": { commit: commitOf("b"), skills: "all" },
      "other/skills": { commit: COMMIT, root: "other", skills: "all" },
    },
    { [urlOf("other/skills", COMMIT)]: answers[URL_OF_SKILLS] ?? notFound },
  );
  const skills = yield* skillsIn(world);
  assertTrue(mentions(outcome, "downloading owner/skills failed"));
  deepStrictEqual(skills, { alpha: "alpha of skills", beta: "beta", gamma: "gamma" });
});

/** @hime5 vpa-skills.test.install-skills.names-an-unusable-cache */
const namesAnUnusableCache = Effect.gen(function* namesAnUnusableCache() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const world = yield* newWorld;
  const answers = yield* published;
  const kept = path.join(world.cache, "vpa", "skills", "owner");
  yield* fs.makeDirectory(path.join(kept, `skills@${COMMIT}.lock`), { recursive: true });
  const outcome = yield* install(
    world,
    { ...ALPHA_AND_BETA, "other/skills": { commit: COMMIT, root: "other", skills: "all" } },
    { ...answers, [urlOf("other/skills", COMMIT)]: answers[URL_OF_SKILLS] ?? notFound },
  );
  const skills = yield* skillsIn(world);
  assertTrue(mentions(outcome, `owner/skills cannot be kept under ${world.cache}`));
  deepStrictEqual(skills, { gamma: "gamma" });
});

/** @hime5 vpa-skills.test.install-skills.asks-nothing-without-a-cache */
const asksNothingWithoutACache = Effect.gen(function* asksNothingWithoutACache() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const world = yield* newWorld;
  const answers = yield* published;
  yield* fs.writeFileString(path.join(world.cache, "vpa"), "");
  const { messages } = yield* install(
    world,
    { ...ALPHA_AND_BETA, "other/skills": { commit: COMMIT, skills: ["gamma"] } },
    answers,
  );
  const requested = yield* Ref.get(world.requests);
  const place = path.join(world.cache, "vpa", "skills");
  const naming = pipe(messages, Arr.map(Str.includes(place)));
  deepStrictEqual({ naming, requested }, { naming: [true], requested: [] });
});

const changeTimes = ({
  root,
  cache,
}: World): Effect.Effect<readonly unknown[], never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const cached = yield* fs.readDirectory(cache, { recursive: true });
    const places = [
      path.join(root, ".agents", "skills"),
      ...pipe(
        cached,
        Arr.map((name) => path.join(cache, name)),
      ),
    ];
    const found = yield* Effect.forEach(places, fs.stat, { concurrency: 1 });
    return pipe(
      found,
      Arr.map(({ mtime }) => mtime),
    );
  }).pipe(Effect.orDie);

/** @hime5 vpa-skills.test.install-skills.does-nothing-twice */
const doesNothingTwice = Effect.gen(function* doesNothingTwice() {
  const world = yield* newWorld;
  const answers = yield* published;
  yield* install(world, ALPHA_AND_BETA, answers);
  const before = yield* changeTimes(world);
  const outcome = yield* install(world, ALPHA_AND_BETA, answers);
  const after = yield* changeTimes(world);
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual(after, before);
  deepStrictEqual(outcome, linked(["alpha", "beta"].length));
  deepStrictEqual(requested, [URL_OF_SKILLS]);
});

/** @hime5 vpa-skills.test.install-skills.makes-no-folder */
const makesNoFolder = Effect.gen(function* makesNoFolder() {
  const fs = yield* FileSystem.FileSystem;
  const world = yield* newWorld;
  const outcome = yield* install(world, {}, {});
  const names = yield* fs.readDirectory(world.root);
  deepStrictEqual({ outcome, names }, { outcome: NOTHING_DONE, names: [] });
});

const writeSkill = (
  folder: string,
  name: string,
  title: string,
): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = path.join(folder, name);
    yield* fs.makeDirectory(directory, { recursive: true });
    yield* fs.writeFileString(path.join(directory, "SKILL.md"), skill("unread", title));
  }).pipe(Effect.orDie);

/** @hime5 vpa-skills.test.install-skills.with-local-skills */
const withLocalSkills: Effect.Effect<World, never, FixtureServices> = Effect.gen(function* local() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const world = yield* newWorld;
  const folder = path.join(world.root, "docs", "skills");
  yield* writeSkill(folder, "alpha", "alpha of docs");
  yield* writeSkill(folder, "delta", "delta of docs");
  yield* fs.writeFileString(path.join(folder, "notes.md"), "no skill\n");
  return world;
}).pipe(Effect.orDie);

/** @hime5 vpa-skills.test.install-skills.links-nothing-empty */
const linksNothingEmpty = Effect.gen(function* linksNothingEmpty() {
  const world = yield* newWorld;
  const { [URL_OF_SKILLS]: whole = notFound } = yield* published;
  const hollow = yield* answering([file("skills/alpha/SKILL.md", "")]);
  yield* install(world, ALPHA_AND_BETA, { [URL_OF_SKILLS]: whole });
  yield* emptied(world);
  const outcome = yield* install(world, ALPHA_AND_BETA, { [URL_OF_SKILLS]: hollow });
  assertTrue(mentions(outcome, "went away during the install"), Arr.join(outcome.messages, "\n"));
  deepStrictEqual(outcome.count, NOTHING_DONE.count);
});

/** @hime5 vpa-skills.test.install-skills.follows-the-settings */
const followsTheSettings = Effect.gen(function* followsTheSettings() {
  const world = yield* withLocalSkills;
  const answers = yield* published;
  yield* install(world, { ...ALPHA_AND_BETA, "./docs/skills": { skills: ["delta"] } }, answers);
  const before = yield* skillsIn(world);
  yield* install(world, choosing({ root: "copies", skills: ["alpha"] }), answers);
  const changed = yield* skillsIn(world);
  yield* install(world, {}, answers);
  const left = yield* skillsIn(world);
  deepStrictEqual(before, { ...WHOLE, delta: "delta of docs" });
  deepStrictEqual([changed, left], [{ alpha: "alpha of copies" }, {}]);
});

/** @hime5 vpa-skills.test.install-skills.links-local-folders */
const linksLocalFolders = Effect.gen(function* linksLocalFolders() {
  const path = yield* Path.Path;
  const world = yield* withLocalSkills;
  yield* install(world, { "./docs/skills": { skills: "all" } }, {});
  const before = yield* skillsIn(world);
  yield* writeSkill(path.join(world.root, "docs", "skills"), "delta", "edited");
  const after = yield* skillsIn(world);
  deepStrictEqual(before, { alpha: "alpha of docs", delta: "delta of docs" });
  deepStrictEqual(after, { alpha: "alpha of docs", delta: "edited" });
});

/** @hime5 vpa-skills.test.install-skills.takes-a-skill-from-one-place */
const takesASkillFromOnePlace = Effect.gen(function* takesASkillFromOnePlace() {
  const world = yield* withLocalSkills;
  const answers = yield* published;
  const settings = { ...ALPHA_AND_BETA, "./docs/skills": { skills: "all" } } as const;
  const outcome = yield* install(world, settings, answers);
  const skills = yield* skillsIn(world);
  deepStrictEqual(outcome.messages, [
    "More than one source provides alpha (owner/skills, ./docs/skills)",
  ]);
  deepStrictEqual(skills, { beta: "beta", delta: "delta of docs" });
});

/** @hime5 vpa-skills.test.install-skills.leaves-a-folder */
const leavesAFolder = Effect.gen(function* leavesAFolder() {
  const world = yield* withLocalSkills;
  const directory = yield* linkOf(world);
  yield* writeSkill(directory, "delta", "delta by hand");
  const outcome = yield* install(world, { "./docs/skills": { skills: "all" } }, {});
  const skills = yield* skillsIn(world);
  assertTrue(mentions(outcome, "delta is no link"), Arr.join(outcome.messages, "\n"));
  deepStrictEqual(outcome.count, ["alpha"].length);
  deepStrictEqual(skills, { alpha: "alpha of docs", delta: "delta by hand" });
});

layer(fixtureLayer)("the skills of a commit", (it) => {
  it.effect("are linked by the names that they give themselves", () => linksTheChosen);

  it.effect("are the outermost ones under every root for all", () => takesAll);

  it.effect("are looked up under the root of each repository", () => followsTheRoot);

  it.effect(
    "are found by name beside skills that others declare twice",
    () => passesOverOtherNames,
  );

  it.effect("are named when a chosen one is missing", () =>
    refuses(
      choosing({ root: "skills", skills: ["alpha", "missing"] }),
      "owner/skills@aaaaaaa under skills has no skill named missing. It has: alpha, beta",
    ),
  );

  it.effect("are refused when a chosen one is declared twice", () =>
    refuses(
      choosing({ skills: ["alpha"] }),
      "owner/skills@aaaaaaa declares alpha (copies/alpha, skills/alpha) in more than one folder",
    ),
  );

  it.effect("are missed when there is none under the root", () =>
    refuses(choosing({ root: "skils", skills: "all" }), "under skils has no skill"),
  );

  it.effect("are refused for all when one of them has no usable name", () =>
    refuses(
      choosing({ root: "odd", skills: "all" }),
      "the frontmatter of odd/SKILL.md has no name",
    ),
  );
});

layer(fixtureLayer)("the archive of a commit", (it) => {
  it.effect.skipIf(process.platform === "win32")(
    "is kept in files that cannot be written, with its programs executable",
    () => keepsFilesAsCommitted,
  );

  it.effect("gives a skill the files that its links lead to", () => followsLinks);

  it.effect(
    "leaves nothing behind when it reaches outside its directory",
    () => keepsNothingThatReachesOutside,
  );

  it.effect("is downloaded once for two installs at the same time", () => downloadsOnce);

  it.effect("is asked for again after GitHub answered 503", () => asksAgain);
});

layer(fixtureLayer)("a commit in the cache", (it) => {
  it.effect("is repaired when a skill was emptied through its link", () => repairs(emptied));

  it.effect("is repaired after a repair that was killed", () => repairs(halfRepaired));

  it.effect("is repaired when a SKILL.md was cut short", () => repairs(cutShort));

  it.effect("is replaced when its index is gone", () => repairs(withoutIndex));

  it.effect("is not linked while a skill of it has no content", () => linksNothingEmpty);
});

layer(fixtureLayer)("the skills of a repository", (it) => {
  it.effect("follow the settings, and leave once they left them", () => followsTheSettings);

  it.effect("stay when their source fails, and those of the others come", () => keepsTheOthers);

  it.effect("come when the cache takes no lock for another source", () => namesAnUnusableCache);

  it.effect(
    "fail with one message when there is no place for the cache",
    () => asksNothingWithoutACache,
  );

  it.effect("are neither downloaded nor linked again in a second run", () => doesNothingTwice);

  it.effect("take no folder when there are none", () => makesNoFolder);

  it.effect("come from one source each", () => takesASkillFromOnePlace);

  it.effect("take no name of a folder that somebody wrote", () => leavesAFolder);
});

layer(fixtureLayer)("the skills in folders of the repository", (it) => {
  it.effect("are named by their folder", () => linksLocalFolders);

  it.effect("need no commit in a folder of the repository", () =>
    refuses(
      { "./docs/skills": { commit: COMMIT, skills: "all" } },
      "./docs/skills is a folder in this repository and takes no commit",
    ),
  );

  it.effect("need a folder that is there", () =>
    refuses({ "./docs/skills": { skills: "all" } }, "./docs/skills is not a folder"),
  );
});
