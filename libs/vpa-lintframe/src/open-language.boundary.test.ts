import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { defineLinter } from "./index.ts";
import { testRepository } from "./testing.ts";
import { markdown, openLanguage } from "./tree.ts";

/** @hime5 vpa-lintframe.test.open-language.not-utf8 */
const NOT_UTF8 = 255;

/** @hime5 vpa-lintframe.test.open-language.files */
const FILES = {
  "a.md": "# é *b*\r\n",
  "docs/b.md": "---\na: 1\n---\n",
  "c.md": Uint8Array.of(NOT_UTF8),
};

/** @hime5 vpa-lintframe.test.open-language.linter */
const linter = defineLinter({
  files: ["**/*"],
  scope: "file",
  settings: Schema.Struct({}),
  lint: () => Effect.succeed({ findings: [] }),
});

/** @hime5 vpa-lintframe.test.open-language.tool */
const tool = defineTool({
  key: "opened",
  manifest: { name: "@vpa-test/opened", version: "0.0.0" },
  module: import.meta.url,
  settings: linter.settings,
  takes: "pathspecs",
  fixes: false,
  check: linter.check,
});

const orNone = Option.getOrElse(() => "none");

const opened = Effect.fn(function* opened() {
  const { root } = yield* testRepository(tool, FILES);
  return { root, language: yield* openLanguage(markdown()) };
});

layer(fixtureLayer)((it) => {
  it.effect("readTrees gives the text as it is written and the tree of each file", () =>
    Effect.gen(function* trees() {
      const { root, language } = yield* opened();
      const read = yield* language.readTrees({ root, paths: ["a.md", "gone.md", "c.md"] });

      expect(
        pipe(
          read,
          Arr.map(({ path, text, problem, document }) => ({
            path,
            text: orNone(text),
            problem: Option.isSome(problem),
            kinds: pipe(
              Option.toArray(document()),
              Arr.flatMap(({ source }) => source.ast.children),
              Arr.map(({ type }) => type),
            ),
          })),
        ),
      ).toStrictEqual([
        { path: "a.md", text: "# é *b*\r\n", problem: false, kinds: ["heading"] },
        { path: "c.md", text: "none", problem: true, kinds: [] },
      ]);
    }),
  );
});

layer(fixtureLayer)((it) => {
  it.effect("readTexts fails with the path that is no file, and findText gives none for it", () =>
    Effect.gen(function* texts() {
      const { root, language } = yield* opened();
      const read = yield* language.readTexts({ root, paths: ["a.md", "gone.md"] });
      const failure = yield* language.readTexts({ root, paths: ["docs"] }).pipe(Effect.flip);

      expect(
        pipe(
          read,
          Arr.map(({ text }) => orNone(text)),
        ),
      ).toStrictEqual(["# é *b*\r\n"]);
      expect(failure.message).toContain("docs: ");
      expect(
        pipe(
          ["a.md", "docs", "gone.md", "a.md/b", "c.md"],
          Arr.map((path) => orNone(language.findText(root, path))),
        ),
      ).toStrictEqual(["# é *b*\r\n", "none", "none", "none", "none"]);
    }),
  );
});

layer(fixtureLayer)((it) => {
  it.effect("parseTrees reads texts that are in no file", () =>
    Effect.gen(function* texts() {
      const { language } = yield* opened();
      const read = yield* language.parseTrees([
        { path: "b.md", text: "- b\n" },
        { path: "a.md", text: "---\na: 1\n---\n" },
      ]);

      expect(
        pipe(
          read,
          Arr.map(({ path, document }) => [
            path,
            pipe(
              document(),
              Option.map(({ source: { ast } }) => ast.end),
              Option.toArray,
            ),
          ]),
        ),
      ).toStrictEqual([
        ["b.md", ["- b\n".length]],
        ["a.md", ["---\na: 1\n---\n".length]],
      ]);
    }),
  );

  it.effect("placeFixes turns bytes of the tree into places of the text as it is written", () =>
    Effect.gen(function* places() {
      const { language } = yield* opened();

      expect(language.placeFixes("é\r\nb\r\n", [{ start: 3, end: 4, text: "c\nd" }])).toStrictEqual(
        [{ start: 3, end: 4, text: "c\r\nd" }],
      );
    }),
  );
});
