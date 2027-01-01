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
  Ref,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";

import { defineTool } from "#/define-tool/index.ts";
import type { ToolContext, ToolServices } from "#/define-tool/index.ts";
import type { Outcome } from "#/diagnostic.ts";
import type { ToolError } from "#/errors.ts";
import { listGitFiles } from "#/list-files/index.ts";

import { fixTool } from "./run-tool.ts";

/** @hime5 vpa.test.fix-files.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

/** @hime5 vpa.test.fix-files.text-file */
const TEXT_FILE = "text.md";

/** @hime5 vpa.test.fix-files.link-file */
const LINK_FILE = "link.md";

/** @hime5 vpa.test.fix-files.mark */
const MARK = "\uFEFF";

/** @hime5 vpa.test.fix-files.replacements */
const REPLACEMENTS = [
  ["aa", "b"],
  ["bb", "c"],
  ["xy", "1"],
  ["yz", "2"],
  ["flip", "flop"],
  ["lop", "lip"],
] as const;

type Findings = Outcome["findings"];

const findingsIn = (file: string, text: string): Findings => [
  ...pipe(
    REPLACEMENTS,
    Arr.flatMap(([word, replacement]) =>
      pipe(
        text,
        Str.indexOf(word),
        Option.map((index): Findings[number] => ({
          rule: `no-${word}`,
          file,
          message: word,
          fix: { start: index, end: index + word.length, text: replacement },
        })),
        Option.toArray,
      ),
    ),
  ),
  ...pipe(
    [{ rule: "keep", file, message: "keep" }],
    Arr.filter(({ message }) => Str.includes(message)(text)),
  ),
];

const checkText = ({
  root,
}: ToolContext<unknown>): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* checkTextFiles() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* listGitFiles(root, ["*.md"]);
    const found = yield* Effect.forEach(
      files,
      (file) =>
        fs
          .readFileString(path.join(root, file))
          .pipe(Effect.map((read) => findingsIn(file, pipe(read, Str.replace(MARK, ""))))),
      { concurrency: 1 },
    );
    return { files: files.length, findings: Arr.flatten(found) };
  });

/** @hime5 vpa.test.fix-files.texts */
const texts = defineTool({
  key: "texts",
  manifest: { name: "@vpa-test/texts", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  takes: "pathspecs",
  fixes: true,
  check: checkText,
});

/** @hime5 vpa.test.fix-files.next-edit */
const NEXT_EDIT = 1;

/** @hime5 vpa.test.fix-files.edits */
const edits = Ref.makeUnsafe<readonly Option.Option<string>[]>([]);

const editText = (root: string): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* edit() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const waiting = yield* Ref.getAndUpdate(edits, Arr.drop(NEXT_EDIT));
    yield* pipe(
      Arr.head(waiting),
      Option.flatten,
      Option.match({
        onNone: () => Effect.void,
        onSome: (text) => fs.writeFileString(path.join(root, TEXT_FILE), text),
      }),
    );
  }).pipe(Effect.orDie);

/** @hime5 vpa.test.fix-files.edited-texts */
const editedTexts = defineTool({
  key: "editedTexts",
  manifest: { name: "@vpa-test/edited-texts", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  takes: "pathspecs",
  fixes: true,
  check: (context) =>
    editText(context.root).pipe(
      Effect.andThen(checkText(context)),
      Effect.tap(() => editText(context.root)),
    ),
});

/** @hime5 vpa.test.fix-files.offset */
const OFFSET = { start: 0, inside: 2, afterInside: 3, far: 1000, farther: 1005 };

/** @hime5 vpa.test.fix-files.ranges */
const RANGES = {
  inside: { start: OFFSET.start, end: OFFSET.inside },
  reversed: { start: OFFSET.afterInside, end: OFFSET.inside },
  outside: { start: OFFSET.far, end: OFFSET.farther },
} as const;

const misplaced = (rule: keyof typeof RANGES, file: string): Findings[number] => ({
  rule,
  file,
  message: rule,
  fix: { ...RANGES[rule], text: "b" },
});

/** @hime5 vpa.test.fix-files.misplaced-texts */
const misplacedTexts = defineTool({
  key: "misplacedTexts",
  manifest: { name: "@vpa-test/misplaced-texts", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  takes: "pathspecs",
  fixes: true,
  check: () =>
    Effect.succeed({
      findings: [
        misplaced("inside", TEXT_FILE),
        misplaced("reversed", TEXT_FILE),
        misplaced("outside", TEXT_FILE),
        misplaced("inside", LINK_FILE),
      ],
    }),
});

/** @hime5 vpa.test.fix-files.utf-16 */
const UTF_16 = Buffer.from(`${MARK}aa`, "utf16le");

/** @hime5 vpa.test.fix-files.fixed */
interface Fixed {
  readonly text: string;
  readonly left: readonly string[];
}

const textRoot = (text: string): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-fix-" });
    yield* fs.writeFileString(path.join(root, "vite.config.ts"), "export default {};\n");
    yield* fs.writeFileString(path.join(root, TEXT_FILE), text);
    yield* run("git", ["init", "-q"], { cwd: root });
    return root;
  }).pipe(Effect.orDie);

const fixedIn = (
  root: string,
  tool: Parameters<typeof fixTool>[0],
): Effect.Effect<Fixed, never, ToolServices> =>
  Effect.gen(function* fixed() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { findings } = yield* fixTool(tool, root);
    const bytes = yield* fs.readFile(path.join(root, TEXT_FILE));
    return {
      text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes),
      left: pipe(
        findings,
        Arr.map(({ message }) => message),
      ),
    };
  }).pipe(Effect.orDie);

const fixedFrom = (text: string): Effect.Effect<Fixed, never, FixtureServices> =>
  textRoot(text).pipe(Effect.flatMap((root) => fixedIn(root, texts)));

/** @hime5 vpa.test.fix-files.fixes-until-clean */
const fixesUntilClean = Effect.gen(function* fixesUntilClean() {
  const fixed = yield* fixedFrom(`${MARK}あ aaaa 😀 xyz keep`);
  deepStrictEqual(fixed, { text: `${MARK}あ c 😀 1z keep`, left: ["keep"] });
});

/** @hime5 vpa.test.fix-files.stops-fixing */
const stopsFixing = Effect.gen(function* stopsFixing() {
  const fixed = yield* fixedFrom("flip");
  deepStrictEqual(fixed, { text: "flip", left: ["flip"] });
});

/** @hime5 vpa.test.fix-files.keeps-edits */
const keepsEdits = Effect.gen(function* keepsEdits() {
  const root = yield* textRoot("aa end");
  yield* Ref.set(edits, [Option.none(), Option.some("edited aa end")]);
  const fixed = yield* fixedIn(root, editedTexts);
  deepStrictEqual(fixed, { text: "edited b end", left: [] });
});

/** @hime5 vpa.test.fix-files.keeps-undone-edits */
const keepsUndoneEdits = Effect.gen(function* keepsUndoneEdits() {
  const root = yield* textRoot("aa long end");
  yield* Ref.set(edits, [Option.some("long aa end"), Option.some("aa long end")]);
  const fixed = yield* fixedIn(root, editedTexts);
  deepStrictEqual(fixed, { text: "b long end", left: [] });
});

/** @hime5 vpa.test.fix-files.fixes-links-once */
const fixesLinksOnce = Effect.gen(function* fixesLinksOnce() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* textRoot("aa end");
  yield* fs.symlink(TEXT_FILE, path.join(root, LINK_FILE)).pipe(Effect.orDie);
  const fixed = yield* fixedIn(root, texts);
  deepStrictEqual(fixed, { text: "b end", left: [] });
});

/** @hime5 vpa.test.fix-files.names-misplaced-fixes */
const namesMisplacedFixes = Effect.gen(function* namesMisplacedFixes() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* textRoot("aa TODO あ😀");
  yield* fs.writeFileString(path.join(root, LINK_FILE), "aa end");
  const { message } = yield* Effect.flip(fixTool(misplacedTexts, root));
  const files = yield* Effect.forEach(
    [LINK_FILE, TEXT_FILE],
    (file) => fs.readFileString(path.join(root, file)),
    { concurrency: 1 },
  );
  deepStrictEqual(
    { message, files },
    {
      message: `reversed が text.md に付けた修正の範囲 [3, 2] は、長さ 11 の本文に当てられない
outside が text.md に付けた修正の範囲 [1000, 1005] は、長さ 11 の本文に当てられない`,
      files: ["b end", "aa TODO あ😀"],
    },
  );
});

/** @hime5 vpa.test.fix-files.checks-shortened-texts-again */
const checksShortenedTextsAgain = Effect.gen(function* checksShortenedTextsAgain() {
  const root = yield* textRoot("a text that ends with xy");
  yield* Ref.set(edits, [Option.none(), Option.some("aa")]);
  const fixed = yield* fixedIn(root, editedTexts);
  deepStrictEqual(fixed, { text: "b", left: [] });
});

/** @hime5 vpa.test.fix-files.names-undecodable-files */
const namesUndecodableFiles = Effect.gen(function* namesUndecodableFiles() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* textRoot("aa end");
  const target = path.join(root, LINK_FILE);
  yield* fs.writeFile(target, UTF_16);
  const { message } = yield* Effect.flip(fixTool(misplacedTexts, root));
  const kept = yield* fs.readFile(target);
  deepStrictEqual(
    { named: Str.includes("link.md は UTF-8 ではない")(message), kept: Arr.fromIterable(kept) },
    { named: true, kept: Arr.fromIterable(UTF_16) },
  );
});

layer(fixtureLayer)("fixing files", (it) => {
  it.effect("applies fixes that do not overlap and checks again until none is left", () =>
    Effect.scoped(fixesUntilClean),
  );

  it.effect("stops when the fixes of two rules undo each other", () => Effect.scoped(stopsFixing));

  it.effect("does not apply fixes to a text that changed during the check", () =>
    Effect.scoped(keepsEdits),
  );

  it.effect("does not apply fixes to a text that was edited and restored during the check", () =>
    Effect.scoped(keepsUndoneEdits),
  );

  it.effect("names the rule, the file and the range of every fix that its text cannot take", () =>
    namesMisplacedFixes.pipe(Effect.scoped, Effect.orDie),
  );

  it.effect("names the file when its fixes cannot be written because it is not UTF-8", () =>
    namesUndecodableFiles.pipe(Effect.scoped, Effect.orDie),
  );

  it.effect("checks again when a text became too short for its fixes during the check", () =>
    Effect.scoped(checksShortenedTextsAgain),
  );

  it.effect("applies the fixes of a file once when a link to it is checked too", () =>
    Effect.scoped(fixesLinksOnce),
  );
});
