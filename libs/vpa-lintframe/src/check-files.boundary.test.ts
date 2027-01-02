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
  Schema,
  String as Str,
  pipe,
} from "effect";
import { ChildProcessSpawner } from "effect/process";

import { defineLinter } from "./index.ts";
import { LOCKFILE } from "./lockfile.test.fixture.ts";
import type { ToolServices } from "./tool-types.ts";

type Linter = ReturnType<typeof defineLinter>;

type Definition = Parameters<typeof defineLinter>[0];

type LintCall = Parameters<Definition["lint"]>[0];

/** @hime5 vpa-lintframe.test.check-files.finding */
type Finding = Effect.Success<ReturnType<Definition["lint"]>>["findings"][number];

/** @hime5 vpa-lintframe.test.check-files.files */
const FILES = {
  ".gitignore": "node_modules\n",
  "a.md": "one\n",
  "docs/b.md": "two\n",
  "docs-old/c.md": "three\n",
  "old/d.md": "four\n",
  "gone.md": "five\n",
  "e.txt": "six\n",
};

/** @hime5 vpa-lintframe.test.check-files.selected */
const SELECTED = ["a.md", "docs-old/c.md", "docs/b.md", "link.md"];

/** @hime5 vpa-lintframe.test.check-files.asking-nothing */
const ASKING_NOTHING = 0;

/** @hime5 vpa-lintframe.test.check-files.nothing-started */
const NOTHING_STARTED = 0;

/** @hime5 vpa-lintframe.test.check-files.whole-file */
const WHOLE_FILE = 0;

/** @hime5 vpa-lintframe.test.check-files.earlier-place */
const EARLIER_PLACE = 1;

/** @hime5 vpa-lintframe.test.check-files.single-run */
const SINGLE_RUN = 1;

/** @hime5 vpa-lintframe.test.check-files.files-checked */
const FILES_CHECKED = 1;

/** @hime5 vpa-lintframe.test.check-files.asking-once */
const ASKING_ONCE = 1;

/** @hime5 vpa-lintframe.test.check-files.later-place */
const LATER_PLACE = 2;

/** @hime5 vpa-lintframe.test.check-files.asking-twice */
const ASKING_TWICE = 2;

/** @hime5 vpa-lintframe.test.check-files.settings */
const SETTINGS = {
  plugins: { notes: { rules: { one: { meta: { description: "Leaves no TODO" } } } } },
  rules: { "notes/one": "error" },
  ignores: ["old/**"],
} as const;

const linterOf = ({ scope, lint }: Pick<Definition, "lint" | "scope">): Linter =>
  defineLinter({ files: ["**/*.md"], scope, settings: Schema.Struct({}), lint });

/** @hime5 vpa-lintframe.test.check-files.long-ago */
const LONG_AGO = 1_577_836_800;

const repository = Effect.fn(function* repository() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-lintframe-" });
  yield* Effect.forEach(
    Rec.toEntries<string, string>({ ...FILES, [LOCKFILE]: "" }),
    ([file, text]) => {
      const target = path.join(root, file);
      return fs
        .makeDirectory(path.dirname(target), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(target, text)));
    },
    { concurrency: 1 },
  );
  yield* run("git", ["init", "-q"], { cwd: root });
  yield* run("git", ["add", "--all"], { cwd: root });
  yield* fs.symlink("a.md", path.join(root, "link.md"));
  yield* fs.remove(path.join(root, "gone.md"));
  yield* fs.utimes(path.join(root, LOCKFILE), LONG_AGO, LONG_AGO);
  return root;
}, Effect.orDie);

/** @hime5 vpa-lintframe.test.check-files.asked */
interface Asked {
  readonly given?: readonly string[];
  readonly linked?: boolean;
}

/** @hime5 vpa-lintframe.test.check-files.outcome */
type Outcome = Effect.Success<ReturnType<Linter["check"]>>;

const outcomeOf = (
  linter: Linter,
  root: string,
  { given = [], linked = false }: Asked = {},
): Effect.Effect<Outcome, never, ToolServices> =>
  linter
    .check({ key: "notes", root, configFiles: [], settings: SETTINGS, arguments: given, linked })
    .pipe(Effect.orDie);

const checked = (
  linter: Linter,
  root: string,
  asked: Asked = {},
): Effect.Effect<readonly Finding[], never, ToolServices> =>
  Effect.map(outcomeOf(linter, root, asked), ({ findings }) => findings);

const countingPrograms = Effect.fn(function* countingPrograms<Value>(
  check: Effect.Effect<Value, never, ToolServices>,
): Effect.fn.Return<number, never, ToolServices> {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const started = yield* Ref.make(NOTHING_STARTED);
  const counted = ChildProcessSpawner.make((command) =>
    Ref.update(started, Num.increment).pipe(Effect.andThen(spawner.spawn(command))),
  );
  yield* check.pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, counted));
  return yield* Ref.get(started);
});

const reportingOn = (places: readonly string[]): Linter =>
  linterOf({
    scope: "repository",
    lint: () =>
      Effect.succeed({
        findings: pipe(
          places,
          Arr.map((file) => ({ rule: "notes/one", file, message: "it is not welcome" })),
        ),
      }),
  });

const filesOf = (findings: readonly Finding[]): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ file }) => file),
  );

/** @hime5 vpa-lintframe.test.check-files.keeps-folders */
const keepsFolders = Effect.gen(function* keepsFolders() {
  const root = yield* repository();
  const linter = reportingOn(["docs-old", "docs/", "e.txt", "docs/b.md", "docs", ".", "a.md"]);
  const all = yield* checked(linter, root);
  const docs = yield* checked(linter, root, { given: ["docs"] });
  deepStrictEqual(
    [filesOf(all), filesOf(docs)],
    [
      [".", "a.md", "docs", "docs-old", "docs/", "docs/b.md", "e.txt"],
      [".", "docs", "docs/", "docs/b.md"],
    ],
  );
});

const twoRulesOnALine = ({ groups }: LintCall): readonly Finding[] =>
  pipe(
    groups,
    Arr.flatMap(({ files }) => files),
    Arr.flatMap((file) => [
      { rule: "notes/two", file, line: LATER_PLACE, column: EARLIER_PLACE, message: "later" },
      { rule: "notes/two", file, line: EARLIER_PLACE, column: LATER_PLACE, message: "same" },
      { rule: "notes/one", file, line: EARLIER_PLACE, column: LATER_PLACE, message: "same" },
      { rule: "notes/two", file, message: "whole" },
    ]),
  );

const places = (findings: readonly Finding[]): readonly unknown[] =>
  pipe(
    findings,
    Arr.map(({ file, line = WHOLE_FILE, column = WHOLE_FILE, message, rule }) => [
      file,
      line,
      column,
      message,
      rule,
    ]),
  );

/** @hime5 vpa-lintframe.test.check-files.orders */
const orders = Effect.gen(function* orders() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repository();
  const linter = linterOf({
    scope: "file",
    lint: (call) => Effect.sync(() => ({ findings: twoRulesOnALine(call) })),
  });
  const first = yield* checked(linter, root);
  yield* fs.writeFileString(path.join(root, "docs/b.md"), "two again\n").pipe(Effect.orDie);
  const second = yield* checked(linter, root);
  const inEach = pipe(
    SELECTED,
    Arr.flatMap((file) => [
      [file, WHOLE_FILE, WHOLE_FILE, "whole", "notes/two"],
      [file, EARLIER_PLACE, LATER_PLACE, "same", "notes/one"],
      [file, EARLIER_PLACE, LATER_PLACE, "same", "notes/two"],
      [file, LATER_PLACE, EARLIER_PLACE, "later", "notes/two"],
    ]),
  );
  deepStrictEqual([places(first), places(second)], [inEach, inEach]);
});

/** @hime5 vpa-lintframe.test.check-files.listed */
const listed = Ref.makeUnsafe<Effect.Success<LintCall["listing"]>>([]);

const askingFor = (times: number, scope: Definition["scope"] = "file"): Linter =>
  linterOf({
    scope,
    lint: ({ listing }) =>
      Effect.forEach(
        pipe([listing, listing], Arr.take(times)),
        (ask) => ask.pipe(Effect.flatMap((entries) => Ref.set(listed, entries))),
        { concurrency: 1 },
      ).pipe(Effect.as({ findings: [] })),
  });

/** @hime5 vpa-lintframe.test.check-files.runs-git-once */
const runsGitOnce = Effect.gen(function* runsGitOnce() {
  const root = yield* repository();
  const some: Asked = { given: ["a.md"], linked: true };
  const runs = yield* Effect.forEach(
    [
      checked(askingFor(ASKING_NOTHING), root, { linked: true }),
      checked(askingFor(ASKING_TWICE), root, { linked: true }),
      checked(askingFor(ASKING_NOTHING), root, some),
      checked(askingFor(ASKING_TWICE), root, some),
      checked(askingFor(ASKING_NOTHING, "repository"), root, some),
      checked(askingFor(ASKING_TWICE, "repository"), root, some),
    ],
    countingPrograms,
    { concurrency: 1 },
  );
  deepStrictEqual(
    runs,
    Arr.makeBy(runs.length, () => SINGLE_RUN),
  );
});

/** @hime5 vpa-lintframe.test.check-files.tells-its-reach */
const tellsItsReach = Effect.gen(function* tellsItsReach() {
  const root = yield* repository();
  const outcomes = yield* Effect.forEach(
    ["file", "repository"] as const,
    (scope) => outcomeOf(askingFor(ASKING_NOTHING, scope), root, { given: ["a.md"] }),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      outcomes,
      Arr.map(({ files, readsWholeRepository }) => [files, readsWholeRepository]),
    ),
    [
      [FILES_CHECKED, false],
      [FILES_CHECKED, true],
    ],
  );
});

/** @hime5 vpa-lintframe.test.check-files.refuses-paths */
const refusesPaths = Effect.gen(function* refusesPaths() {
  const root = yield* repository();
  const given = ["a.md", "no-such.md", "e.txt", "old", "gone.md"];
  const messages = yield* Effect.forEach(
    ["file", "repository"] as const,
    (scope) =>
      askingFor(ASKING_NOTHING, scope)
        .check({ key: "notes", root, configFiles: [], settings: SETTINGS, arguments: given })
        .pipe(
          Effect.flip,
          Effect.map(({ message }) => message),
          Effect.orDie,
        ),
    { concurrency: 1 },
  );
  const refusal = Arr.join(
    [
      "渡したパスに検査するファイルが無い",
      "  no-such.md に当たるファイルが Git の一覧に無い",
      "  e.txt は notes の対象ではない",
      "  old は notes の対象ではない",
      "  gone.md に当たるファイルが Git の一覧に無い",
    ],
    "\n",
  );
  deepStrictEqual(messages, [refusal, refusal]);
});

/** @hime5 vpa-lintframe.test.check-files.hands-the-listing */
const handsTheListing = Effect.gen(function* handsTheListing() {
  const root = yield* repository();
  yield* checked(askingFor(ASKING_ONCE), root, { given: ["docs"] });
  const entries = yield* Ref.get(listed);
  deepStrictEqual(
    pipe(
      entries,
      Arr.map(({ path, kind }) => `${path} ${kind}`),
      Arr.sortBy(Str.Order),
    ),
    [
      ".gitignore file",
      "a.md file",
      "docs-old/c.md file",
      "docs/b.md file",
      "e.txt file",
      "link.md link",
      "old/d.md file",
    ],
  );
});

/** @hime5 vpa-lintframe.test.check-files.asked-files */
const askedFiles = Ref.makeUnsafe<LintCall["asked"]>([]);

const askedOf = Effect.fn(function* askedOf(
  scope: Definition["scope"],
  root: string,
  asked: Asked = {},
): Effect.fn.Return<LintCall["asked"], never, ToolServices> {
  yield* Ref.set(askedFiles, []);
  const linter = linterOf({
    scope,
    lint: (call) => Ref.set(askedFiles, call.asked).pipe(Effect.as({ findings: [] })),
  });
  yield* checked(linter, root, asked);
  return yield* Effect.map(Ref.get(askedFiles), Arr.sortBy(Str.Order));
});

/** @hime5 vpa-lintframe.test.check-files.tells-the-asked-files */
const tellsTheAskedFiles = Effect.gen(function* tellsTheAskedFiles() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repository();
  const each = yield* askedOf("file", root);
  yield* fs.writeFileString(path.join(root, "docs/b.md"), "two again\n").pipe(Effect.orDie);
  const changed = yield* askedOf("file", root);
  const all = yield* askedOf("repository", root);
  const some = yield* askedOf("repository", root, { given: ["docs", "a.md"] });
  deepStrictEqual(
    [each, changed, all, some],
    [SELECTED, ["docs/b.md"], SELECTED, ["a.md", "docs/b.md"]],
  );
});

layer(fixtureLayer)("checking files", (it) => {
  it.effect("keeps a finding on a folder when an asked file lies in it", () =>
    Effect.scoped(keepsFolders),
  );

  it.effect("reports in the same order whether findings are new or remembered", () =>
    Effect.scoped(orders),
  );

  it.effect("runs Git once, also for some paths and a linter that asks for everything", () =>
    Effect.scoped(runsGitOnce),
  );

  it.effect("tells that a linter of the whole repository reads all of it for one path", () =>
    Effect.scoped(tellsItsReach),
  );

  it.effect("names every given path that leads to no file of the linter", () =>
    Effect.scoped(refusesPaths),
  );

  it.effect("tells the linter which of its files stay in the report", () =>
    Effect.scoped(tellsTheAskedFiles),
  );

  it.effect("hands every entry that Git lists to the linter, with its kind", () =>
    Effect.scoped(handsTheListing),
  );
});
