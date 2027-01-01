import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Number as Num,
  Path,
  Record as Rec,
  Ref,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcessSpawner } from "effect/process";

import type { ToolServices } from "#/define-tool/index.ts";

import { listGitFiles } from "./git.ts";
import { listTargets } from "./given-files.ts";

/** @hime5 vpa.test.given-files.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

/** @hime5 vpa.test.given-files.none */
const NONE = 0;

/** @hime5 vpa.test.given-files.listing */
const LISTING = 1;

/** @hime5 vpa.test.given-files.one-question */
const ONE_QUESTION = 2;

/** @hime5 vpa.test.given-files.question-each-and-together */
const QUESTION_EACH_AND_TOGETHER = 4;

/** @hime5 vpa.test.given-files.files */
const FILES = {
  ".gitignore": "ignored.md\n",
  "a.md": "",
  "app/[id]/page.md": "",
  "app/i/page.md": "",
  "docs/b.md": "",
  "docs/deep/c.md": "",
  "docs-old/d.md": "",
  "ignored.md": "",
  "package.json": "",
  "日本/語 語.md": "",
};

/** @hime5 vpa.test.given-files.targets */
const TARGETS = [
  "a.md",
  "app/[id]/page.md",
  "app/i/page.md",
  "docs-old/d.md",
  "docs/b.md",
  "docs/deep/c.md",
  "日本/語 語.md",
];

const isMarkdown = Str.endsWith(".md");

const repository = (): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-given-" });
    yield* Effect.forEach(
      Rec.toEntries(FILES),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1 },
    );
    yield* run("git", ["init", "-q"], { cwd: root });
    yield* fs.makeDirectory(path.join(root, "empty"));
    return root;
  }).pipe(Effect.orDie);

const targetsOf = (root: string, given: readonly string[]): ReturnType<typeof listTargets> =>
  listTargets({ key: "notes", root, arguments: given }, isMarkdown).pipe(
    Effect.map(Arr.sortWith((file) => file, Str.Order)),
  );

const refusalOf = (
  root: string,
  given: readonly string[],
): Effect.Effect<string, never, ToolServices> =>
  targetsOf(root, given).pipe(
    Effect.flip,
    Effect.map(({ message }) => message),
    Effect.orDie,
  );

const countingPrograms = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, ToolServices>,
): Effect.Effect<number, Failure, ToolServices> =>
  Effect.gen(function* counting() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const started = yield* Ref.make(NONE);
    const counted = ChildProcessSpawner.make((command) =>
      Ref.update(started, Num.increment).pipe(Effect.andThen(spawner.spawn(command))),
    );
    yield* effect.pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, counted));
    return yield* Ref.get(started);
  });

/** @hime5 vpa.test.given-files.leads */
const leads = Effect.gen(function* leads() {
  const root = yield* repository();
  const found = yield* Effect.forEach(
    [[], ["docs"], ["docs/b.md", "docs", "a.md"], ["app/*.md", ":!app/i"], ["docs", ":!docs/deep"]],
    (given) => targetsOf(root, given),
    { concurrency: "unbounded" },
  );
  deepStrictEqual(found, [
    TARGETS,
    ["docs/b.md", "docs/deep/c.md"],
    ["a.md", "docs/b.md", "docs/deep/c.md"],
    ["app/[id]/page.md"],
    ["docs/b.md"],
  ]);
});

/** @hime5 vpa.test.given-files.names-every-path */
const namesEveryPath = Effect.gen(function* namesEveryPath() {
  const root = yield* repository();
  const message = yield* refusalOf(root, [
    "a.md",
    "no-such.md",
    "package.json",
    "*.txt",
    "ignored.md",
    "empty",
    "a.md/",
  ]);
  deepStrictEqual(Str.split(message, "\n"), [
    "渡したパスに検査するファイルが無い",
    "  no-such.md に当たるファイルが Git の一覧に無い",
    "  package.json は notes の対象ではない",
    "  *.txt に当たるファイルが Git の一覧に無い",
    "  ignored.md に当たるファイルが Git の一覧に無い",
    "  empty に当たるファイルが Git の一覧に無い",
    "  a.md/ に当たるファイルが Git の一覧に無い",
  ]);
});

/** @hime5 vpa.test.given-files.refused-by-git */
const refusedByGit = Effect.gen(function* refusedByGit() {
  const root = yield* repository();
  const message = yield* refusalOf(root, ["../outside.md", "a.md", "no-such.md", ""]);
  deepStrictEqual(
    pipe(
      [
        "'../outside.md' is outside repository",
        "no-such.md に当たるファイルが",
        "empty string is not a valid pathspec",
      ],
      Arr.map((words) => Str.includes(words)(message)),
    ),
    [true, true, true],
  );
});

const formsOf = (root: string, name: string): readonly string[] => [
  name,
  `./${name}`,
  `${name}/`,
  `${name}/.`,
  `${root}/${name}`,
  `empty/../${name}`,
  `${name}x`,
  `:(literal)${name}`,
  `:(literal)${name}/`,
];

/** @hime5 vpa.test.given-files.agrees-with-git */
const agreesWithGit = Effect.gen(function* agreesWithGit() {
  const root = yield* repository();
  const given = pipe(
    ["a.md", "docs", "docs/deep", "日本/語 語.md"],
    Arr.flatMap((name) => formsOf(root, name)),
    Arr.appendAll([".", "./", root, `${root}/`, ":(literal)", ":(literal)app/[id]/page.md"]),
    Arr.appendAll(["app/[id]/page.md", "app/?/page.md", "docs/*.md", ":(glob)**/*.md", ":/docs"]),
  );
  const found = yield* Effect.forEach(
    given,
    (path) =>
      Effect.all(
        [
          listTargets({ key: "notes", root, arguments: [path] }, () => true).pipe(
            Effect.orElseSucceed((): readonly string[] => []),
          ),
          listGitFiles(root, [path]),
        ],
        { concurrency: "unbounded" },
      ),
    { concurrency: "unbounded" },
  );
  deepStrictEqual(
    pipe(
      found,
      Arr.map(([ours]) => Arr.sort(ours, Str.Order)),
    ),
    pipe(
      found,
      Arr.map(([, theirs]) => Arr.sort(theirs, Str.Order)),
    ),
  );
});

/** @hime5 vpa.test.given-files.through-a-link */
const throughALink = Effect.gen(function* throughALink() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repository();
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-given-" });
  const linked = path.join(directory, "linked");
  yield* fs.symlink(root, linked);
  const real = yield* fs.realPath(root);
  const found = yield* targetsOf(linked, [path.join(real, "docs", "b.md")]);
  deepStrictEqual(found, ["docs/b.md"]);
});

/** @hime5 vpa.test.given-files.asks-git-seldom */
const asksGitSeldom = Effect.gen(function* asksGitSeldom() {
  const root = yield* repository();
  const runs = yield* Effect.forEach(
    [
      [],
      ["a.md", "./docs/", `${root}/docs-old`, ":(literal)app/[id]/page.md"],
      ["docs/*.md"],
      ["docs/*.md", "a.md", "app/?/*"],
    ],
    (given) => countingPrograms(targetsOf(root, given)),
    { concurrency: 1 },
  );
  deepStrictEqual(runs, [LISTING, LISTING, ONE_QUESTION, QUESTION_EACH_AND_TOGETHER]);
});

layer(fixtureLayer)("listTargets", (it) => {
  it.effect("lists the targets that the given paths lead to, or all of them without a path", () =>
    Effect.scoped(leads),
  );

  it.effect("names every given path that leads to no target", () => Effect.scoped(namesEveryPath));

  it.effect("names the paths that Git does not take", () => Effect.scoped(refusedByGit));

  it.effect("finds the files that Git finds for the same path", () => Effect.scoped(agreesWithGit));

  it.effect("finds a path that reaches the repository through a link", () =>
    Effect.scoped(throughALink),
  );

  it.effect("asks Git again only for a path that is not a name in the listing", () =>
    Effect.scoped(asksGitSeldom),
  );
});
