import { createRequire } from "node:module";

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
  Record as Rec,
  Ref,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";

import { defineLinter } from "./index.ts";
import { LOCKFILE } from "./lockfile.test.fixture.ts";
import type { Finding, ToolError, ToolServices } from "./tool-types.ts";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

/** @hime5 vpa-lintframe.test.looks.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

/** @hime5 vpa-lintframe.test.looks.own */
const OwnSchema = Schema.Struct({});

type LintCall = Parameters<
  Parameters<typeof defineLinter<RuleMeta, typeof OwnSchema.fields>>[0]["lint"]
>[0];

/** @hime5 vpa-lintframe.test.looks.edit */
type Edit = Effect.Effect<void, never, FileSystem.FileSystem | Path.Path>;

/** @hime5 vpa-lintframe.test.looks.linted */
const linted = Ref.makeUnsafe<readonly string[]>([]);

/** @hime5 vpa-lintframe.test.looks.before-reading */
const beforeReading = Ref.makeUnsafe<Edit>(Effect.void);

/** @hime5 vpa-lintframe.test.looks.after-reading */
const afterReading = Ref.makeUnsafe<Edit>(Effect.void);

const once = (edit: Ref.Ref<Edit>): Edit => Ref.getAndSet(edit, Effect.void).pipe(Effect.flatten);

const originOf = Effect.fn(function* originOf(
  root: string,
  file: string,
): Effect.fn.Return<string, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const place = path.join(root, file);
  const text = yield* fs.readFileString(place).pipe(Effect.orDie);
  const target = yield* fs.readLink(place).pipe(Effect.tapError(Effect.logDebug), Effect.option);
  return Option.match(target, {
    onNone: () => `says ${Str.trim(text)}`,
    onSome: (to) => `leads to ${to}, which says ${Str.trim(text)}`,
  });
});

const lint = Effect.fn(function* lint({
  root,
  groups,
}: LintCall): Effect.fn.Return<readonly Finding[], ToolError, ToolServices> {
  const files = pipe(
    groups,
    Arr.flatMap((group) => group.files),
  );
  yield* Ref.update(linted, Arr.appendAll(files));
  yield* once(beforeReading);
  const findings = yield* Effect.forEach(
    files,
    (file) =>
      originOf(root, file).pipe(Effect.map((message) => ({ rule: "notes/origin", file, message }))),
    { concurrency: 1 },
  );
  yield* once(afterReading);
  return findings;
});

/** @hime5 vpa-lintframe.test.looks.notes */
const notes = defineLinter<RuleMeta, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "file",
  settings: OwnSchema,
  lint: (call) => Effect.map(lint(call), (findings) => ({ findings })),
});

/** @hime5 vpa-lintframe.test.looks.plugin */
const plugin = notes.definePlugin({
  rules: { origin: notes.defineRule({ meta: { description: "Says what a note is" } }) },
});

/** @hime5 vpa-lintframe.test.looks.settings */
const settings: (typeof notes)["settings"]["Type"] = {
  plugins: { notes: plugin },
  rules: { "notes/origin": "error" },
};

/** @hime5 vpa-lintframe.test.looks.long-ago */
const LONG_AGO = 1_577_836_800;

/** @hime5 vpa-lintframe.test.looks.tree */
interface Tree {
  readonly fs: FileSystem.FileSystem;
  readonly at: (file: string) => string;
}

const edited: (
  root: string,
  edit: (tree: Tree) => Effect.Effect<unknown, PlatformError.PlatformError>,
) => Edit = Effect.fn(function* edited(
  root: string,
  edit: (tree: Tree) => Effect.Effect<unknown, PlatformError.PlatformError>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const at = (file: string): string => path.join(root, file);
  yield* edit({ fs, at }).pipe(Effect.orDie);
});

const age = (root: string, files: readonly string[]): Edit =>
  edited(root, ({ fs, at }) =>
    Effect.forEach(files, (file) => fs.utimes(at(file), LONG_AGO, LONG_AGO), { concurrency: 1 }),
  );

const renamed = (root: string, from: string, to: string): Edit =>
  edited(root, ({ fs, at }) => fs.rename(at(from), at(to)));

const pointed = (root: string, file: string, target: string): Edit =>
  edited(root, ({ fs, at }) =>
    Effect.andThen(fs.remove(at(file), { force: true }), fs.symlink(target, at(file))),
  );

/** @hime5 vpa-lintframe.test.looks.given */
interface Given {
  readonly files: Readonly<Record<string, string>>;
  readonly links?: Readonly<Record<string, string>>;
}

const repository = Effect.fn(function* repository({ files, links = {} }: Given) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-lintframe-" });
  yield* fs.makeDirectory(path.join(root, "node_modules/.pnpm"), { recursive: true });
  yield* fs.makeDirectory(path.join(root, "texts"));
  yield* Effect.forEach(
    [...Rec.toEntries(files), [LOCKFILE, ""] as const],
    ([file, text]) => fs.writeFileString(path.join(root, file), text),
    { concurrency: 1 },
  );
  yield* Effect.forEach(Rec.toEntries(links), ([file, target]) => pointed(root, file, target), {
    concurrency: 1,
  });
  yield* run("git", ["init", "-q"], { cwd: root });
  yield* age(root, [...Rec.keys(files), LOCKFILE, "texts", "."]);
  return root;
}, Effect.orDie);

const checked = Effect.fn(function* checked(root: string) {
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
}, Effect.orDie);

const foundAfter = Effect.fn(function* foundAfter(
  given: Given,
  change: (root: string) => Edit,
): Effect.fn.Return<readonly string[], never, FixtureServices> {
  const root = yield* repository(given);
  yield* checked(root);
  yield* change(root);
  yield* age(root, ["."]);
  const { found } = yield* checked(root);
  return found;
});

/** @hime5 vpa-lintframe.test.looks.remembers-links */
const remembersLinks = Effect.gen(function* remembersLinks() {
  const root = yield* repository({
    files: { "texts/note.txt": "SECRET\n" },
    links: { "link.md": "texts/note.txt" },
  });
  const found = ["link.md leads to texts/note.txt, which says SECRET"];
  const first = yield* checked(root);
  const second = yield* checked(root);
  deepStrictEqual(
    [first, second],
    [
      { found, linted: ["link.md"] },
      { found, linted: [] },
    ],
  );
});

/** @hime5 vpa-lintframe.test.looks.sees-a-link-become-a-file */
const seesALinkBecomeAFile = Effect.gen(function* seesALinkBecomeAFile() {
  const found = yield* foundAfter(
    { files: { "note.md": "SECRET\n" }, links: { "link.md": "note.md" } },
    (root) => renamed(root, "note.md", "link.md"),
  );
  deepStrictEqual(found, ["link.md says SECRET"]);
});

/** @hime5 vpa-lintframe.test.looks.sees-a-file-become-a-link */
const seesAFileBecomeALink = Effect.gen(function* seesAFileBecomeALink() {
  const found = yield* foundAfter(
    { files: { "note.md": "SECRET\n", "same.md": "SECRET\n" } },
    (root) => pointed(root, "same.md", "note.md"),
  );
  deepStrictEqual(found, ["note.md says SECRET", "same.md leads to note.md, which says SECRET"]);
});

/** @hime5 vpa-lintframe.test.looks.sees-a-link-point-elsewhere */
const seesALinkPointElsewhere = Effect.gen(function* seesALinkPointElsewhere() {
  const found = yield* foundAfter(
    {
      files: { "texts/note.txt": "SECRET\n", "texts/same.txt": "SECRET\n" },
      links: { "link.md": "texts/note.txt" },
    },
    (root) => pointed(root, "link.md", "texts/same.txt"),
  );
  deepStrictEqual(found, ["link.md leads to texts/same.txt, which says SECRET"]);
});

/** @hime5 vpa-lintframe.test.looks.sees-a-target-that-was-swapped */
const seesATargetThatWasSwapped = Effect.gen(function* seesATargetThatWasSwapped() {
  const root = yield* repository({
    files: { "texts/note.txt": "SECRET\n", "texts/other.txt": "nothing\n" },
    links: { "link.md": "texts/note.txt" },
  });
  const swap = Effect.andThen(
    renamed(root, "texts/note.txt", "texts/kept.txt"),
    renamed(root, "texts/other.txt", "texts/note.txt"),
  );
  const swapBack = Effect.andThen(
    renamed(root, "texts/note.txt", "texts/other.txt"),
    renamed(root, "texts/kept.txt", "texts/note.txt"),
  );
  yield* Ref.set(beforeReading, swap);
  yield* Ref.set(afterReading, swapBack);
  const during = yield* checked(root);
  const after = yield* checked(root);
  deepStrictEqual(
    [during.found, after.found],
    [
      ["link.md leads to texts/note.txt, which says nothing"],
      ["link.md leads to texts/note.txt, which says SECRET"],
    ],
  );
});

/** @hime5 vpa-lintframe.test.looks.rule-module */
const RULE_MODULE = "texts/rule.cjs";

/** @hime5 vpa-lintframe.test.looks.sees-a-module-change */
const seesAModuleChange = Effect.gen(function* seesAModuleChange() {
  const root = yield* repository({
    files: { "note.md": "SECRET\n", [RULE_MODULE]: "module.exports = 1;\n" },
  });
  const importing = edited(root, ({ at }) =>
    Effect.sync((): unknown => createRequire(at(RULE_MODULE))(at(RULE_MODULE))),
  );
  yield* Ref.set(beforeReading, importing);
  const first = yield* checked(root);
  const second = yield* checked(root);
  yield* edited(root, ({ fs, at }) => fs.writeFileString(at(RULE_MODULE), "module.exports = 2;\n"));
  yield* age(root, [RULE_MODULE]);
  const third = yield* checked(root);
  deepStrictEqual([first.linted, second.linted, third.linted], [["note.md"], [], ["note.md"]]);
});

layer(fixtureLayer)("remembering what a link leads to", (it) => {
  it.effect("remembers what was found through a link", () => Effect.scoped(remembersLinks));

  it.effect("checks again after a link became a file with the same content", () =>
    Effect.scoped(seesALinkBecomeAFile),
  );

  it.effect("checks again after a file became a link to the same content", () =>
    Effect.scoped(seesAFileBecomeALink),
  );

  it.effect("checks again after a link was pointed at another file with the same content", () =>
    Effect.scoped(seesALinkPointElsewhere),
  );

  it.effect("remembers nothing when another file stood in for the target during the check", () =>
    Effect.scoped(seesATargetThatWasSwapped),
  );
});

layer(fixtureLayer)("remembering what a rule imports during the check", (it) => {
  it.effect("checks again after such a module changed", () => Effect.scoped(seesAModuleChange));
});
