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
import type { Scope } from "effect";

import type { Outcome } from "./diagnostic.ts";
import { checksFailed } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import { listGitFiles } from "./git.ts";
import { fixTool } from "./run-tool.ts";
import { defineTool } from "./tool.ts";
import type { ToolContext, ToolServices } from "./tool.ts";

/** @hime5 vpa.test.fix-passes.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

type Finding = Outcome["findings"][number];

/** @hime5 vpa.test.fix-passes.texts */
type Texts = Readonly<Record<string, string>>;

/** @hime5 vpa.test.fix-passes.text-file */
const TEXT_FILE = "[text].md";

/** @hime5 vpa.test.fix-passes.copy-file */
const COPY_FILE = "copy.md";

/** @hime5 vpa.test.fix-passes.other-file */
const OTHER_FILE = "other.md";

/** @hime5 vpa.test.fix-passes.text-start */
const TEXT_START = 0;

/** @hime5 vpa.test.fix-passes.long-ago */
const LONG_AGO = 1_700_000_000;

/** @hime5 vpa.test.fix-passes.far-ahead */
const FAR_AHEAD = 4_000_000_000;

/** @hime5 vpa.test.fix-passes.shorter */
const SHORTER = { aa: "b", bb: "c" } as const;

/** @hime5 vpa.test.fix-passes.only-the-text */
const ONLY_THE_TEXT = [":(literal)[text].md"];

/** @hime5 vpa.test.fix-passes.everything */
const EVERYTHING: readonly string[] = [];

/** @hime5 vpa.test.fix-passes.asked */
const asked = Ref.makeUnsafe<readonly (readonly string[])[]>([]);

/** @hime5 vpa.test.fix-passes.during-the-check */
const duringTheCheck = Ref.makeUnsafe<Option.Option<string>>(Option.none());

const shorterIn = (file: string, text: string): readonly Finding[] =>
  pipe(
    Rec.toEntries(SHORTER),
    Arr.map(([word, replacement]) =>
      pipe(
        text,
        Str.indexOf(word),
        Option.map((index): Finding => ({
          rule: `no-${word}`,
          file,
          message: word,
          fix: { range: [index, index + word.length], text: replacement },
        })),
      ),
    ),
    Arr.getSomes,
  );

const copyIn = ({ [TEXT_FILE]: text = "", [COPY_FILE]: copy = text }: Texts): readonly Finding[] =>
  pipe(
    [
      {
        rule: "same-as-text",
        file: COPY_FILE,
        message: "copy",
        fix: { range: [TEXT_START, copy.length], text } as const,
      },
    ],
    Arr.filter(() => text !== copy),
  );

const writeAt = (
  target: string,
  text: string,
  time: number,
): Effect.Effect<void, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) =>
      fs.writeFileString(target, text).pipe(Effect.andThen(fs.utimes(target, time, time))),
    ),
    Effect.orDie,
  );

const textsIn = (root: string): Effect.Effect<Texts, never, ToolServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* listGitFiles(root, ["*.md"]);
    const texts = yield* Effect.forEach(
      files,
      (file) =>
        fs
          .readFileString(path.join(root, file))
          .pipe(Effect.map((text): readonly [string, string] => [file, text])),
      { concurrency: 1 },
    );
    return Rec.fromEntries(texts);
  }).pipe(Effect.orDie);

const editText = (root: string): Effect.Effect<void, never, ToolServices> =>
  Effect.gen(function* edit() {
    const path = yield* Path.Path;
    const waiting = yield* Ref.getAndSet(duringTheCheck, Option.none());
    yield* Option.match(waiting, {
      onNone: () => Effect.void,
      onSome: (text) => writeAt(path.join(root, TEXT_FILE), text, FAR_AHEAD),
    });
  });

const everyText = Arr.match({
  onEmpty: () => ["*.md"],
  onNonEmpty: (given: readonly string[]) => given,
});

const checkTexts = ({
  root,
  arguments: given,
}: ToolContext<unknown>): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    yield* Ref.update(asked, Arr.append(given));
    const files = yield* listGitFiles(root, everyText(given));
    const texts = yield* textsIn(root);
    yield* editText(root);
    return {
      files: files.length,
      findings: pipe(
        [...shorterIn(TEXT_FILE, texts[TEXT_FILE] ?? ""), ...copyIn(texts)],
        Arr.filter(({ file }) => Arr.contains(files, file)),
      ),
    };
  });

/** @hime5 vpa.test.fix-passes.definition */
const DEFINITION = {
  manifest: { name: "@vpa-test/passes", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  takes: "pathspecs",
  fixes: true,
} as const;

/** @hime5 vpa.test.fix-passes.by-file */
const byFile = defineTool({ ...DEFINITION, key: "byFile", check: checkTexts });

/** @hime5 vpa.test.fix-passes.as-a-whole */
const asAWhole = defineTool({
  ...DEFINITION,
  key: "asAWhole",
  check: (context) =>
    checkTexts(context).pipe(
      Effect.map((outcome): Outcome => ({ ...outcome, readsWholeRepository: true })),
    ),
});

/** @hime5 vpa.test.fix-passes.without-arguments */
const withoutArguments = defineTool({
  ...DEFINITION,
  key: "withoutArguments",
  takes: "nothing",
  check: checkTexts,
});

/** @hime5 vpa.test.fix-passes.without-paths */
const withoutPaths = defineTool({
  ...DEFINITION,
  key: "withoutPaths",
  check: (context) =>
    checkTexts(context).pipe(
      Effect.filterOrFail(
        () => Arr.isReadonlyArrayEmpty(context.arguments),
        () => checksFailed("no target"),
      ),
    ),
});

const rootWith = (texts: Texts, time: number): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-passes-" });
    yield* Effect.forEach(
      Rec.toEntries({ ...texts, "vite.config.ts": "export default {};\n" }),
      ([file, text]) => writeAt(path.join(root, file), text, time),
      { concurrency: 1, discard: true },
    );
    yield* run("git", ["init", "-q"], { cwd: root });
    return root;
  }).pipe(Effect.orDie);

/** @hime5 vpa.test.fix-passes.fixed */
interface Fixed {
  readonly texts: Texts;
  readonly asked: readonly (readonly string[])[];
  readonly left: readonly string[];
}

const fixedBy = (
  tool: Parameters<typeof fixTool>[0],
  texts: Texts,
  time = LONG_AGO,
): Effect.Effect<Fixed, never, ToolServices> =>
  Effect.gen(function* fixed() {
    const root = yield* rootWith(texts, time);
    yield* Ref.set(asked, []);
    const { findings } = yield* fixTool(tool, root);
    return {
      texts: yield* textsIn(root),
      asked: yield* Ref.get(asked),
      left: pipe(
        findings,
        Arr.map(({ message }) => message),
      ),
    };
  }).pipe(Effect.scoped, Effect.orDie);

/** @hime5 vpa.test.fix-passes.checks-only-changed-files */
const checksOnlyChangedFiles = Effect.gen(function* checksOnlyChangedFiles() {
  const fixed = yield* fixedBy(byFile, { [TEXT_FILE]: "aaaa", [OTHER_FILE]: "aa" });
  deepStrictEqual(fixed, {
    texts: { [TEXT_FILE]: "c", [OTHER_FILE]: "aa" },
    asked: [EVERYTHING, ONLY_THE_TEXT, ONLY_THE_TEXT, ONLY_THE_TEXT, EVERYTHING],
    left: [],
  });
});

/** @hime5 vpa.test.fix-passes.checks-everything-each-time */
const checksEverythingEachTime = Effect.gen(function* checksEverythingEachTime() {
  const fixed = yield* Effect.forEach(
    [asAWhole, withoutArguments],
    (tool) => fixedBy(tool, { [TEXT_FILE]: "aaaa" }),
    { concurrency: 1 },
  );
  const expected: Fixed = {
    texts: { [TEXT_FILE]: "c" },
    asked: [EVERYTHING, EVERYTHING, EVERYTHING, EVERYTHING],
    left: [],
  };
  deepStrictEqual(fixed, [expected, expected]);
});

/** @hime5 vpa.test.fix-passes.fixes-what-a-fix-brings */
const fixesWhatAFixBrings = Effect.gen(function* fixesWhatAFixBrings() {
  const fixed = yield* fixedBy(byFile, { [TEXT_FILE]: "aa", [COPY_FILE]: "aa" });
  deepStrictEqual(fixed, {
    texts: { [TEXT_FILE]: "b", [COPY_FILE]: "b" },
    asked: [EVERYTHING, ONLY_THE_TEXT, EVERYTHING, [":(literal)copy.md"], EVERYTHING],
    left: [],
  });
});

/** @hime5 vpa.test.fix-passes.checks-everything-after-a-failure */
const checksEverythingAfterAFailure = Effect.gen(function* checksEverythingAfterAFailure() {
  const fixed = yield* fixedBy(withoutPaths, { [TEXT_FILE]: "aa" });
  deepStrictEqual(fixed, {
    texts: { [TEXT_FILE]: "b" },
    asked: [EVERYTHING, ONLY_THE_TEXT, EVERYTHING],
    left: [],
  });
});

/** @hime5 vpa.test.fix-passes.keeps-edits */
const keepsEdits = Effect.gen(function* keepsEdits() {
  const fixed = yield* Effect.forEach(
    [LONG_AGO, FAR_AHEAD],
    (time) =>
      Ref.set(duringTheCheck, Option.some("long aa end")).pipe(
        Effect.andThen(fixedBy(byFile, { [TEXT_FILE]: "aa long end" }, time)),
        Effect.map(({ texts }) => texts[TEXT_FILE]),
      ),
    { concurrency: 1 },
  );
  deepStrictEqual(fixed, ["long b end", "long b end"]);
});

/** @hime5 vpa.test.fix-passes.leaves-others-unread */
const leavesOthersUnread = Effect.gen(function* leavesOthersUnread() {
  const path = yield* Path.Path;
  const reads = yield* Ref.make<readonly string[]>([]);
  yield* fixedBy(byFile, { [TEXT_FILE]: "aa", [OTHER_FILE]: "aa" }).pipe(
    Effect.updateService(FileSystem.FileSystem, (fs) => ({
      ...fs,
      readFile: (file): ReturnType<typeof fs.readFile> =>
        Ref.update(reads, Arr.append(path.basename(file))).pipe(Effect.andThen(fs.readFile(file))),
    })),
  );
  const names = yield* Ref.get(reads);
  deepStrictEqual(Arr.dedupe(names), [TEXT_FILE]);
});

layer(fixtureLayer, { excludeTestServices: true })("passing over the files with fixes", (it) => {
  it.effect(
    "checks only the changed files until none changes, then everything once",
    () => checksOnlyChangedFiles,
  );

  it.effect(
    "checks everything in each pass when the tool reads the whole repository or takes no paths",
    () => checksEverythingEachTime,
  );

  it.effect("fixes a finding that a fix in another file brings about", () => fixesWhatAFixBrings);

  it.effect(
    "checks everything when the tool cannot check only the changed files",
    () => checksEverythingAfterAFailure,
  );

  it.effect(
    "does not apply fixes to a file that changed during the check without a new length or time",
    () => keepsEdits,
  );

  it.effect("does not read a file that has no fix", () => leavesOthersUnread);
});
