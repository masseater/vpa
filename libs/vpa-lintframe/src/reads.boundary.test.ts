import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, notDeepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  Ref,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";

import { defineLinter } from "./index.ts";
import type { Lint as LintFiles } from "./lint-file/index.ts";
import { LOCKFILE } from "./lockfile.test.fixture.ts";
import type { ToolError, ToolServices } from "./tool-types.ts";

/** @hime5 vpa-lintframe.test.reads.linted */
type Linted = Effect.Success<ReturnType<LintFiles<never, unknown>>>;

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

/** @hime5 vpa-lintframe.test.reads-boundary.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

/** @hime5 vpa-lintframe.test.reads-boundary.own */
const OwnSchema = Schema.Struct({});

type Lint = Parameters<typeof defineLinter<RuleMeta, typeof OwnSchema.fields>>[0]["lint"];

/** @hime5 vpa-lintframe.test.reads-boundary.tree */
interface Tree {
  readonly fs: FileSystem.FileSystem;
  readonly at: (file: string) => string;
}

/** @hime5 vpa-lintframe.test.reads-boundary.edit */
type Edit = (tree: Tree) => Effect.Effect<void, PlatformError.PlatformError>;

/** @hime5 vpa-lintframe.test.reads-boundary.edits */
interface Edits {
  readonly before: Edit;
  readonly after: Edit;
}

const nothing: Edit = () => Effect.void;

const written =
  (file: string, text: string): Edit =>
  ({ fs, at }) =>
    fs.writeFileString(at(file), text);

const removed =
  (file: string): Edit =>
  ({ fs, at }) =>
    fs.remove(at(file), { recursive: true, force: true });

const renamed =
  (from: string, to: string): Edit =>
  ({ fs, at }) =>
    fs.rename(at(from), at(to));

const linked =
  (file: string, target: string): Edit =>
  ({ fs, at }) =>
    fs.symlink(target, at(file));

const folder =
  (name: string): Edit =>
  ({ fs, at }) =>
    fs.makeDirectory(at(name));

const inTurn =
  (...edits: readonly Edit[]): Edit =>
  (tree) =>
    Effect.forEach(edits, (edit) => edit(tree), { concurrency: 1, discard: true });

/** @hime5 vpa-lintframe.test.reads-boundary.no-edits */
const NO_EDITS: Edits = { before: nothing, after: nothing };

/** @hime5 vpa-lintframe.test.reads-boundary.around-reading */
const aroundReading = Ref.makeUnsafe(NO_EDITS);

/** @hime5 vpa-lintframe.test.reads-boundary.linted */
const linted = Ref.makeUnsafe<readonly string[]>([]);

const asFound = (own: Linted): Linted => own;

/** @hime5 vpa-lintframe.test.reads-boundary.answer */
const answer = Ref.makeUnsafe(asFound);

/** @hime5 vpa-lintframe.test.reads-boundary.seen */
interface Seen {
  readonly place: string;
  readonly text: string;
}

/** @hime5 vpa-lintframe.test.reads-boundary.looking */
interface Looking extends Tree {
  readonly listedAt: (place: string) => string;
}

const treeIn = (root: string): Effect.Effect<Tree, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* tree() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return { fs, at: (file) => path.join(root, file) };
  });

const namedIn = (text: string): readonly string[] =>
  pipe(
    Str.split(text, "\n"),
    Arr.filter(Str.startsWith("see ")),
    Arr.map(Str.slice("see ".length)),
  );

const textAt = ({ fs, at }: Tree, place: string): Effect.Effect<string> => {
  const names = fs
    .readDirectory(at(place))
    .pipe(Effect.map(Arr.sortBy(Str.Order)), Effect.map(Arr.join(" ")));
  return Effect.firstSuccessOf([fs.readFileString(at(place)), names]).pipe(
    Effect.orElseSucceed(() => "nothing"),
  );
};

const seenFrom =
  (looking: Looking) =>
  (place: string): Effect.Effect<readonly Seen[]> =>
    Effect.gen(function* look() {
      const text = yield* textAt(looking, place);
      const further = yield* Effect.forEach(namedIn(text), seenFrom(looking), { concurrency: 1 });
      return [
        { place, text: `${looking.listedAt(place)} ${Str.replaceAll(text, "\n", " ")}` },
        ...Arr.flatten(further),
      ];
    });

const answerFrom = (seen: ReadonlyMap<string, readonly Seen[]>): Linted => ({
  findings: pipe(
    Arr.fromIterable(seen),
    Arr.map(([file, all]) => ({
      rule: "notes/seen",
      file,
      message: pipe(
        all,
        Arr.map(({ place, text }) => `${place}: ${text}`),
        Arr.join("; "),
      ),
    })),
  ),
  reads: pipe(
    Rec.fromEntries(seen),
    Rec.map((all) =>
      pipe(
        all,
        Arr.map(({ place }) => place),
      ),
    ),
  ),
});

const lookingIn = ({
  root,
  listing,
}: Parameters<Lint>[0]): Effect.Effect<Looking, ToolError, ToolServices> =>
  Effect.gen(function* looking() {
    const tree = yield* treeIn(root);
    const listed = yield* listing;
    const listedAt = (place: string): string =>
      pipe(
        listed,
        Arr.filter(({ path }) => path === place || Str.startsWith(`${place}/`)(path)),
        Arr.map(({ path, kind }) => `${path} is a ${kind}`),
        Arr.sortBy(Str.Order),
        Arr.join(" and "),
      );
    return { ...tree, listedAt };
  });

const lint: Lint = (call) =>
  Effect.gen(function* lintNotes() {
    const looking = yield* lookingIn(call);
    const files = pipe(
      call.groups,
      Arr.flatMap((group) => group.files),
    );
    yield* Ref.update(linted, Arr.appendAll(files));
    const { before, after } = yield* Ref.getAndSet(aroundReading, NO_EDITS);
    yield* Effect.orDie(before(looking));
    const seen = yield* Effect.forEach(files, seenFrom(looking), { concurrency: 1 });
    yield* Effect.orDie(after(looking));
    const change = yield* Ref.get(answer);
    const byFile = new Map(Arr.zip(files, seen));
    return change(answerFrom(byFile));
  });

/** @hime5 vpa-lintframe.test.reads-boundary.notes */
const notes = defineLinter<RuleMeta, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "file",
  settings: OwnSchema,
  lint,
});

/** @hime5 vpa-lintframe.test.reads-boundary.plugin */
const plugin = notes.definePlugin({
  rules: {
    seen: notes.defineRule({
      meta: { description: "Says what a note leads to", readsOtherFiles: true },
    }),
  },
});

/** @hime5 vpa-lintframe.test.reads-boundary.settings */
const settings: (typeof notes)["settings"]["Type"] = {
  plugins: { notes: plugin },
  rules: { "notes/seen": "error" },
};

/** @hime5 vpa-lintframe.test.reads-boundary.long-ago */
const LONG_AGO = 1_577_836_800;

const aged: Edit = ({ fs, at }) =>
  Effect.gen(function* aging() {
    const names = yield* fs.readDirectory(at("."), { recursive: true });
    const places = pipe(
      names,
      Arr.filter((name) => !Str.startsWith("node_modules")(name)),
      Arr.appendAll([LOCKFILE, "."]),
    );
    yield* Effect.forEach(places, (place) => fs.utimes(at(place), LONG_AGO, LONG_AGO), {
      concurrency: 1,
    });
  });

/** @hime5 vpa-lintframe.test.reads-boundary.fixture */
const fixture = inTurn(
  folder("node_modules"),
  folder("node_modules/.pnpm"),
  written(LOCKFILE, ""),
  folder("parts"),
  folder("kept"),
  folder("lost"),
  folder("alone"),
  written("a.md", "see parts/one.txt\nsee lost/gone/away.txt\nsee parts"),
  written("b.md", "nothing to see"),
  written("c.md", "see alone"),
  written("alone/one.txt", "one"),
  written("parts/one.txt", "see parts/two.txt"),
  written("parts/two.txt", "two"),
  written("kept/other.txt", "other"),
);

/** @hime5 vpa-lintframe.test.reads-boundary.repository */
const repository: Effect.Effect<string, never, FixtureServices> = Effect.gen(
  function* repository() {
    const { makeTempDirectoryScoped } = yield* FileSystem.FileSystem;
    const root = yield* makeTempDirectoryScoped({ prefix: "vpa-lintframe-" });
    const tree = yield* treeIn(root);
    yield* fixture(tree);
    yield* run("git", ["init", "-q"], { cwd: root });
    yield* aged(tree);
    return root;
  },
).pipe(Effect.orDie);

/** @hime5 vpa-lintframe.test.reads-boundary.checked */
interface Checked {
  readonly found: readonly string[];
  readonly linted: readonly string[];
}

const checked = (root: string): Effect.Effect<Checked, ToolError, ToolServices> =>
  Effect.gen(function* checkOnce() {
    yield* Ref.set(linted, []);
    const { findings } = yield* notes.check({
      key: "notes",
      root,
      configFiles: [],
      settings,
      arguments: [],
    });
    return {
      found: pipe(
        findings,
        Arr.map(({ file, message }) => `${file} ${message}`),
      ),
      linted: yield* Ref.get(linted),
    };
  });

/** @hime5 vpa-lintframe.test.reads-boundary.checks */
interface Checks {
  readonly first: Checked;
  readonly second: Checked;
  readonly fresh: Checked;
}

const checkedAround = (between: Edit): Effect.Effect<Checks, never, FixtureServices> =>
  Effect.gen(function* around() {
    const root = yield* repository;
    const tree = yield* treeIn(root);
    const first = yield* checked(root);
    yield* inTurn(between, aged)(tree);
    const second = yield* checked(root);
    yield* removed("node_modules/.cache")(tree);
    const fresh = yield* checked(root);
    return { first, second, fresh };
  }).pipe(Effect.orDie);

/** @hime5 vpa-lintframe.test.reads-boundary.remembers */
const remembers = Effect.gen(function* remembers() {
  const { first, second, fresh } = yield* checkedAround(nothing);
  deepStrictEqual(first.linted, ["a.md", "b.md", "c.md"]);
  deepStrictEqual(second, { found: first.found, linted: [] });
  deepStrictEqual(fresh, first);
});

/** @hime5 vpa-lintframe.test.reads-boundary.keeps-what-did-not-change */
const keepsWhatDidNotChange = Effect.gen(function* keepsWhatDidNotChange() {
  const root = yield* repository;
  const tree = yield* treeIn(root);
  yield* checked(root);
  yield* inTurn(written("b.md", "still nothing"), aged)(tree);
  const second = yield* checked(root);
  const third = yield* checked(root);
  deepStrictEqual([second.linted, third.linted], [["b.md"], []]);
});

const looksAgainAfter = (
  change: Edit,
  note = "a.md",
): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* looksAgain() {
    const { first, second, fresh } = yield* checkedAround(change);
    notDeepStrictEqual(second.found, first.found);
    deepStrictEqual(second, { found: fresh.found, linted: [note] });
  });

const looksAgainWithout = (edits: Edits): Effect.Effect<void, never, FixtureServices> =>
  Ref.set(aroundReading, edits).pipe(Effect.andThen(looksAgainAfter(nothing)));

const answered = (
  change: (own: Linted) => Linted,
): Effect.Effect<Checked, ToolError, FixtureServices> =>
  Effect.gen(function* changing() {
    const root = yield* repository;
    yield* Ref.set(answer, change);
    yield* checked(root);
    return yield* checked(root);
  }).pipe(Effect.ensuring(Ref.set(answer, asFound)));

/** @hime5 vpa-lintframe.test.reads-boundary.refuses-strange-files */
const refusesStrangeFiles = Effect.gen(function* refusesStrangeFiles() {
  const { message } = yield* Effect.flip(
    answered(({ findings, reads }) => ({ findings, reads: { ...reads, "kept/other.txt": [] } })),
  );
  deepStrictEqual(
    message,
    "lint が、検査を頼んでいないファイルを reads に入れた\n  kept/other.txt",
  );
});

/** @hime5 vpa-lintframe.test.reads-boundary.distrusts-findings-elsewhere */
const distrustsFindingsElsewhere = Effect.gen(function* distrustsFindingsElsewhere() {
  const second = yield* answered(({ findings, reads = {} }) => ({
    findings: [...findings, { rule: "notes/seen", file: "kept/other.txt", message: "unused" }],
    reads,
  }));
  deepStrictEqual(second.linted, ["a.md", "b.md", "c.md"]);
});

/** @hime5 vpa-lintframe.test.reads-boundary.change */
interface Change {
  readonly name: string;
  readonly change: Edit;
  readonly note?: string;
}

/** @hime5 vpa-lintframe.test.reads-boundary.changes */
const CHANGES: readonly Change[] = [
  {
    name: "the content of a file that is read through another one",
    change: written("parts/two.txt", "three"),
  },
  {
    name: "a file that was read to a link with the same content",
    change: inTurn(
      renamed("parts/two.txt", "kept/two.txt"),
      linked("parts/two.txt", "../kept/two.txt"),
    ),
  },
  {
    name: "a file that was read to a folder",
    change: inTurn(removed("parts/two.txt"), folder("parts/two.txt")),
  },
  { name: "a file that was read to nothing", change: removed("parts/two.txt") },
  {
    name: "nothing to a file",
    change: inTurn(folder("lost/gone"), written("lost/gone/away.txt", "back")),
  },
  { name: "the names in a folder", change: written("parts/three.txt", "three") },
  {
    name: "the names that git ignores in a folder",
    change: inTurn(
      written(".git/info/exclude", "parts/hidden.txt\n"),
      written("parts/hidden.txt", "hidden"),
    ),
  },
  { name: "what git lists", change: written(".git/info/exclude", "parts/two.txt\n") },
  {
    name: "what git lists below a folder",
    change: written(".git/info/exclude", "alone/one.txt\n"),
    note: "c.md",
  },
];

/** @hime5 vpa-lintframe.test.reads-boundary.swap */
const swap = inTurn(
  renamed("parts/two.txt", "kept/moving"),
  renamed("kept/other.txt", "parts/two.txt"),
  renamed("kept/moving", "kept/other.txt"),
);

/** @hime5 vpa-lintframe.test.reads-boundary.undone */
const UNDONE: readonly (Edits & { readonly name: string })[] = [
  { name: "stood for a file that was read", before: swap, after: swap },
  {
    name: "lay in a folder that was read",
    before: written("parts/three.txt", "three"),
    after: removed("parts/three.txt"),
  },
  {
    name: "lay where nothing was",
    before: inTurn(folder("lost/gone"), written("lost/gone/away.txt", "back")),
    after: removed("lost/gone"),
  },
];

layer(fixtureLayer)("remembering what a rule found in other files", (it) => {
  it.effect("reads nothing again when nothing changed", () => Effect.scoped(remembers));

  it.effect("keeps what it knows of the files that did not change", () =>
    keepsWhatDidNotChange.pipe(Effect.scoped, Effect.orDie),
  );

  it.effect.each(CHANGES)("checks again after a change of $name", ({ change, note }) =>
    Effect.scoped(looksAgainAfter(change, note)),
  );

  it.effect.each(UNDONE)("remembers nothing when something else $name during the check", (edits) =>
    Effect.scoped(looksAgainWithout(edits)),
  );
});

layer(fixtureLayer)("naming what was read", (it) => {
  it.effect("refuses a file that the linter was not given", () =>
    Effect.scoped(refusesStrangeFiles),
  );

  it.effect("remembers no reads beside a finding on a file that the linter was not given", () =>
    Effect.scoped(distrustsFindingsElsewhere),
  );
});
