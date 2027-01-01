import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Ref,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";

import { defineLinter } from "./index.ts";
import type { Finding, ToolError, ToolServices } from "./tool-types.ts";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

/** @hime5 vpa-lintframe.test.each-file.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

/** @hime5 vpa-lintframe.test.each-file.note-rule */
interface NoteRule extends RuleMeta {
  readonly word: string;
}

/** @hime5 vpa-lintframe.test.each-file.own */
const OwnSchema = Schema.Struct({});

type LintCall = Parameters<
  Parameters<typeof defineLinter<NoteRule, typeof OwnSchema.fields>>[0]["lint"]
>[0];

type Active = LintCall["groups"][number]["rules"][number];

/** @hime5 vpa-lintframe.test.each-file.note */
const NOTE = "a.md";

/** @hime5 vpa-lintframe.test.each-file.other-note */
const OTHER_NOTE = "other.md";

/** @hime5 vpa-lintframe.test.each-file.broken */
const BROKEN = "<<<";

/** @hime5 vpa-lintframe.test.each-file.allow */
const ALLOW = "allow ";

/** @hime5 vpa-lintframe.test.each-file.linted */
const linted = Ref.makeUnsafe<readonly string[]>([]);

/** @hime5 vpa-lintframe.test.each-file.during-lint */
const duringLint = Ref.makeUnsafe<Effect.Effect<void, never, FileSystem.FileSystem>>(Effect.void);

const wordOf = ({ rule }: Active): string =>
  pipe(
    Option.liftPredicate(rule, Predicate.hasProperty("word")),
    Option.map(({ word }) => word),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => ""),
  );

const allowedIn = (text: string): readonly string[] =>
  pipe(Str.split(text, "\n"), Arr.filter(Str.startsWith(ALLOW)), Arr.map(Str.slice(ALLOW.length)));

/** @hime5 vpa-lintframe.test.each-file.texts */
interface Texts {
  readonly text: string;
  readonly otherText: string;
}

const brokenIdsIn = ({ text, otherText }: Texts, rules: readonly Active[]): readonly string[] => {
  const isBroken = (active: Active): boolean => {
    const breaks = Str.includes(wordOf(active));
    if (active.rule.meta.readsOtherFiles === true) {
      return breaks(otherText);
    }
    return breaks(text);
  };
  return pipe(
    rules,
    Arr.filter(isBroken),
    Arr.map(({ id }) => id),
  );
};

const reportedIn = (texts: Texts, rules: readonly Active[]): readonly string[] => {
  if (Str.includes(BROKEN)(texts.text)) {
    return ["notes/syntax"];
  }
  const allowed = allowedIn(texts.text);
  const broken = brokenIdsIn(texts, rules);
  return [
    ...Arr.difference(broken, allowed),
    ...pipe(
      Arr.difference(allowed, broken),
      Arr.map(() => "notes/unused-allow"),
    ),
  ];
};

const lint = (call: LintCall): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.gen(function* lintNotes() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const edit = yield* Ref.getAndSet(duringLint, Effect.void);
    yield* edit;
    const read = (file: string): Effect.Effect<string> =>
      fs.readFileString(path.join(call.root, file)).pipe(Effect.orElseSucceed(() => ""));
    const otherText = yield* read(OTHER_NOTE);
    const lintNote =
      (rules: readonly Active[]) =>
      (file: string): Effect.Effect<readonly Finding[]> =>
        Effect.gen(function* lintOne() {
          yield* Ref.update(linted, Arr.append(file));
          const text = yield* read(file);
          return pipe(
            reportedIn({ text, otherText }, rules),
            Arr.map((rule) => ({ rule, file, message: rule })),
          );
        });
    const found = yield* Effect.forEach(
      call.groups,
      ({ files, rules }) => Effect.forEach(files, lintNote(rules), { concurrency: 1 }),
      { concurrency: 1 },
    );
    return pipe(found, Arr.flatten, Arr.flatten);
  });

/** @hime5 vpa-lintframe.test.each-file.notes */
const notes = defineLinter<NoteRule, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "file",
  settings: OwnSchema,
  lint: (call) => Effect.map(lint(call), (findings) => ({ findings })),
});

/** @hime5 vpa-lintframe.test.each-file.plugin */
const plugin = notes.definePlugin({
  rules: {
    todo: notes.defineRule({ meta: { description: "Leaves no TODO" }, word: "TODO" }),
    other: notes.defineRule({
      meta: { description: "Leaves no DRAFT in other.md", readsOtherFiles: true },
      word: "DRAFT",
    }),
  },
});

type Settings = (typeof notes)["settings"]["Type"];

/** @hime5 vpa-lintframe.test.each-file.todo */
const TODO: Settings = { plugins: { notes: plugin }, rules: { "notes/todo": "error" } };

/** @hime5 vpa-lintframe.test.each-file.both */
const BOTH: Settings = {
  plugins: { notes: plugin },
  rules: { "notes/todo": "error", "notes/other": "error" },
};

/** @hime5 vpa-lintframe.test.each-file.long-ago */
const LONG_AGO = 1_577_836_800;

const age = (paths: readonly string[]): Effect.Effect<void, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) =>
      Effect.forEach(paths, (path) => fs.utimes(path, LONG_AGO, LONG_AGO), {
        concurrency: 1,
        discard: true,
      }),
    ),
    Effect.orDie,
  );

const write = (file: string, text: string): Effect.Effect<void, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.writeFileString(file, text)),
    Effect.orDie,
  );

/** @hime5 vpa-lintframe.test.each-file.lockfile */
const LOCKFILE = "pnpm-lock.yaml";

const repository = (
  given: Readonly<Record<string, string>>,
  lockfiles: readonly string[] = [LOCKFILE],
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const files = { ...given, ...Rec.fromIterableWith(lockfiles, (name) => [name, "first\n"]) };
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-lintframe-" });
    const paths = pipe(
      Rec.keys(files),
      Arr.map((file) => path.join(root, file)),
    );
    yield* fs.makeDirectory(path.join(root, "node_modules"));
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, text]) => write(path.join(root, file), text),
      { concurrency: 1, discard: true },
    );
    yield* run("git", ["init", "-q"], { cwd: root });
    yield* age([...paths, root]);
    return root;
  }).pipe(Effect.orDie);

/** @hime5 vpa-lintframe.test.each-file.checked */
interface Checked {
  readonly found: readonly string[];
  readonly linted: readonly string[];
}

type ToolContext = Parameters<(typeof notes)["check"]>[0];

const checked = (
  root: string,
  settings: Settings,
  given: Partial<ToolContext> = {},
): Effect.Effect<Checked, never, ToolServices> =>
  Effect.gen(function* checkOnce() {
    yield* Ref.set(linted, []);
    const { findings } = yield* notes.check({
      key: "notes",
      root,
      configFiles: [],
      settings,
      arguments: [],
      ...given,
    });
    const files = yield* Ref.get(linted);
    return {
      found: pipe(
        findings,
        Arr.map(({ file, rule }) => `${file} ${rule}`),
        Arr.sortBy(Str.Order),
      ),
      linted: pipe(files, Arr.dedupe, Arr.sortBy(Str.Order)),
    };
  }).pipe(Effect.orDie);

const checkedTwice = (
  files: Readonly<Record<string, string>>,
  settings: Settings,
): Effect.Effect<readonly [Checked, Checked], never, FixtureServices> =>
  Effect.gen(function* twice() {
    const root = yield* repository(files);
    const first = yield* checked(root, settings);
    const second = yield* checked(root, settings);
    return [first, second] as const;
  });

/** @hime5 vpa-lintframe.test.each-file.keeps-own-findings */
const keepsOwnFindings = Effect.gen(function* keepsOwnFindings() {
  const [first, second] = yield* checkedTwice({ [NOTE]: `${BROKEN}\n` }, TODO);
  deepStrictEqual(
    [first, second],
    [
      { found: ["a.md notes/syntax"], linted: [NOTE] },
      { found: ["a.md notes/syntax"], linted: [] },
    ],
  );
});

/** @hime5 vpa-lintframe.test.each-file.keeps-used-directives */
const keepsUsedDirectives = Effect.gen(function* keepsUsedDirectives() {
  const [first, second] = yield* checkedTwice({ [NOTE]: "TODO\nallow notes/todo\n" }, BOTH);
  deepStrictEqual([first.found, second.found], [[], []]);
});

/** @hime5 vpa-lintframe.test.each-file.sees-other-files */
const seesOtherFiles = Effect.gen(function* seesOtherFiles() {
  const path = yield* Path.Path;
  const root = yield* repository({ [NOTE]: "allow notes/other\n", [OTHER_NOTE]: "DRAFT\n" });
  const draft = yield* checked(root, BOTH);
  yield* write(path.join(root, OTHER_NOTE), "done\n");
  const done = yield* checked(root, BOTH);
  deepStrictEqual(
    [draft.found, done.found],
    [["other.md notes/other"], ["a.md notes/unused-allow"]],
  );
});

const foundAfterUndoing = (
  before: string,
  during: string,
): Effect.Effect<readonly string[], never, FixtureServices> =>
  Effect.gen(function* undone() {
    const path = yield* Path.Path;
    const root = yield* repository({ [NOTE]: before });
    const file = path.join(root, NOTE);
    yield* Ref.set(duringLint, write(file, during));
    yield* checked(root, TODO);
    yield* write(file, before);
    const { found } = yield* checked(root, TODO);
    return found;
  });

/** @hime5 vpa-lintframe.test.each-file.ignores-undone-edits */
const ignoresUndoneEdits = Effect.gen(function* ignoresUndoneEdits() {
  const clean = yield* foundAfterUndoing("clean\n", "TODO\n");
  const left = yield* foundAfterUndoing("TODO\n", "clean\n");
  deepStrictEqual([clean, left], [[], ["a.md notes/todo"]]);
});

const undoingAfterStat = (
  fs: FileSystem.FileSystem,
  directory: string,
  undo: Effect.Effect<void, never, FileSystem.FileSystem>,
): FileSystem.FileSystem => ({
  ...fs,
  stat: (seen) =>
    pipe(
      fs.stat(seen),
      Effect.tap(() =>
        pipe(
          undo,
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.when(Effect.succeed(seen === directory)),
        ),
      ),
    ),
});

const checkedWhileUndoing = (root: string, file: string): ReturnType<typeof checked> =>
  Effect.gen(function* checkedOnce() {
    const fs = yield* FileSystem.FileSystem;
    const undoing = undoingAfterStat(fs, root, write(file, "TODO\n"));
    const aged = age([file]);
    yield* Ref.set(duringLint, Effect.andThen(write(file, "clean\n"), aged));
    return yield* checked(root, TODO).pipe(Effect.provideService(FileSystem.FileSystem, undoing));
  });

/** @hime5 vpa-lintframe.test.each-file.ignores-edits-undone-while-storing */
const ignoresEditsUndoneWhileStoring = Effect.gen(function* ignoresEditsUndoneWhileStoring() {
  const path = yield* Path.Path;
  const root = yield* repository({ [NOTE]: "TODO\n" });
  yield* checkedWhileUndoing(root, path.join(root, NOTE));
  const { found } = yield* checked(root, TODO);
  deepStrictEqual(found, ["a.md notes/todo"]);
});

/** @hime5 vpa-lintframe.test.each-file.configured */
interface Configured {
  readonly config: string;
  readonly lintedNow: Effect.Effect<readonly string[], never, ToolServices>;
}

const configured = (): Effect.Effect<Configured, never, FixtureServices> =>
  Effect.gen(function* configuredFromOutside() {
    const path = yield* Path.Path;
    const outside = yield* repository({ "shared.ts": "1\n" });
    const root = yield* repository({ [NOTE]: "TODO\n" });
    const config = path.join(outside, "shared.ts");
    return {
      config,
      lintedNow: checked(root, TODO, { configFiles: [config] }).pipe(
        Effect.map((once) => once.linted),
      ),
    };
  });

/** @hime5 vpa-lintframe.test.each-file.notices-config-changes */
const noticesConfigChanges = Effect.gen(function* noticesConfigChanges() {
  const { config, lintedNow } = yield* configured();
  const first = yield* lintedNow;
  const same = yield* lintedNow;
  yield* write(config, "2\n");
  yield* age([config]);
  const changed = yield* lintedNow;
  const again = yield* lintedNow;
  deepStrictEqual([first, same, changed, again], [[NOTE], [], [NOTE], []]);
});

const rewritten = (
  root: string,
  file: string,
  text: string,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* rewrite() {
    const path = yield* Path.Path;
    yield* write(path.join(root, file), text);
    yield* age([path.join(root, file)]);
  });

/** @hime5 vpa-lintframe.test.each-file.notices-lockfile-changes */
const noticesLockfileChanges = Effect.gen(function* noticesLockfileChanges() {
  const root = yield* repository({ [NOTE]: "TODO\n" });
  const first = yield* checked(root, TODO);
  const same = yield* checked(root, TODO);
  yield* rewritten(root, LOCKFILE, "second\n");
  const changed = yield* checked(root, TODO);
  deepStrictEqual([first.linted, same.linted, changed.linted], [[NOTE], [], [NOTE]]);
});

/** @hime5 vpa-lintframe.test.each-file.distrusts-missing-lockfile */
const distrustsMissingLockfile = Effect.gen(function* distrustsMissingLockfile() {
  const root = yield* repository({ [NOTE]: "TODO\n" }, []);
  const first = yield* checked(root, TODO);
  const again = yield* checked(root, TODO);
  deepStrictEqual([first.linted, again.linted], [[NOTE], [NOTE]]);
});

/** @hime5 vpa-lintframe.test.each-file.distrusts-fresh-config */
const distrustsFreshConfig = Effect.gen(function* distrustsFreshConfig() {
  const { config, lintedNow } = yield* configured();
  yield* write(config, "2\n");
  const fresh = yield* lintedNow;
  const again = yield* lintedNow;
  yield* age([config]);
  const settled = yield* lintedNow;
  deepStrictEqual([fresh, again, settled], [[NOTE], [NOTE], [NOTE]]);
});

/** @hime5 vpa-lintframe.test.each-file.checks-without-cache */
const checksWithoutCache = Effect.gen(function* checksWithoutCache() {
  const path = yield* Path.Path;
  const root = yield* repository({ [NOTE]: "TODO\n" });
  yield* write(path.join(root, "node_modules", ".cache"), "a file, not a directory\n");
  const { found } = yield* checked(root, TODO);
  deepStrictEqual(found, ["a.md notes/todo"]);
});

/** @hime5 vpa-lintframe.test.each-file.keeps-the-rest */
const keepsTheRest = Effect.gen(function* keepsTheRest() {
  const root = yield* repository({ [NOTE]: "TODO\n", [OTHER_NOTE]: "done\n" });
  yield* checked(root, TODO);
  yield* rewritten(root, NOTE, "TODO again\n");
  const given = yield* checked(root, TODO, { arguments: [NOTE] });
  const all = yield* checked(root, TODO);
  deepStrictEqual([given.linted, all.linted], [[NOTE], []]);
});

const removed = (
  root: string,
  file: string,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* remove() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.remove(path.join(root, file)).pipe(Effect.orDie);
    yield* age([root]);
  });

const rememberedText = (
  root: string,
): Effect.Effect<string, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* readRemembered() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const index = path.join(root, "node_modules", ".cache", "notes", "findings.json");
    return yield* fs.readFileString(index).pipe(Effect.orDie);
  });

/** @hime5 vpa-lintframe.test.each-file.forgets-removed-files */
const forgetsRemovedFiles = Effect.gen(function* forgetsRemovedFiles() {
  const root = yield* repository({ [NOTE]: "TODO\n", [OTHER_NOTE]: "done\n" });
  yield* checked(root, TODO);
  yield* removed(root, OTHER_NOTE);
  yield* rewritten(root, NOTE, "TODO again\n");
  yield* checked(root, TODO);
  const kept = yield* rememberedText(root);
  deepStrictEqual([Str.includes(NOTE)(kept), Str.includes(OTHER_NOTE)(kept)], [true, false]);
});

/** @hime5 vpa-lintframe.test.each-file.undecodable */
const UNDECODABLE = 255;

/** @hime5 vpa-lintframe.test.each-file.tells-bytes-apart */
const tellsBytesApart = Effect.gen(function* tellsBytesApart() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repository({ [NOTE]: "\uFFFD" });
  yield* checked(root, TODO);
  yield* fs.writeFile(path.join(root, NOTE), Uint8Array.of(UNDECODABLE)).pipe(Effect.orDie);
  const undecoded = yield* checked(root, TODO);
  deepStrictEqual(undecoded.linted, [NOTE]);
});

/** @hime5 vpa-lintframe.test.each-file.lints-with-a-linked-linter */
const lintsWithALinkedLinter = Effect.gen(function* lintsWithALinkedLinter() {
  const root = yield* repository({ [NOTE]: "TODO\n" });
  yield* checked(root, TODO);
  const linked = yield* checked(root, TODO, { linked: true });
  deepStrictEqual(linked, { found: ["a.md notes/todo"], linted: [NOTE] });
});

layer(fixtureLayer)("checking each file", (it) => {
  it.effect("reports again what the linter finds by itself, such as a syntax error", () =>
    Effect.scoped(keepsOwnFindings),
  );

  it.effect("takes no directive for unused because the rule it names was remembered", () =>
    Effect.scoped(keepsUsedDirectives),
  );

  it.effect("sees that a directive became unused when another file changed", () =>
    Effect.scoped(seesOtherFiles),
  );

  it.effect("keeps what it knows of the files outside the arguments", () =>
    Effect.scoped(keepsTheRest),
  );

  it.effect("forgets the files that are gone", () => Effect.scoped(forgetsRemovedFiles));

  it.effect("tells two texts apart that decode to the same characters", () =>
    Effect.scoped(tellsBytesApart),
  );
});

layer(fixtureLayer)("trusting what is remembered", (it) => {
  it.effect("remembers nothing about a file that changed during the check", () =>
    Effect.scoped(ignoresUndoneEdits),
  );

  it.effect("remembers nothing about a file whose edit is undone while it is remembered", () =>
    Effect.scoped(ignoresEditsUndoneWhileStoring),
  );

  it.effect("lints again after a config file outside the repository changed", () =>
    Effect.scoped(noticesConfigChanges),
  );

  it.effect("lints again after the lockfile changed", () => Effect.scoped(noticesLockfileChanges));

  it.effect("remembers nothing without a lockfile, which tells the version of the linter", () =>
    Effect.scoped(distrustsMissingLockfile),
  );

  it.effect("remembers nothing while a config file may have changed since it was loaded", () =>
    Effect.scoped(distrustsFreshConfig),
  );

  it.effect("remembers nothing for a linter that is linked from its own repository", () =>
    Effect.scoped(lintsWithALinkedLinter),
  );

  it.effect("checks when it cannot write what it remembers", () =>
    Effect.scoped(checksWithoutCache),
  );
});
