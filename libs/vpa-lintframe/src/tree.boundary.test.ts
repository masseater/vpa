import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, Formatter, Option, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { defineLinter } from "./index.ts";
import { lintFiles, testRepository } from "./testing.ts";
import { defineRule, lintTrees, nativeLanguage } from "./tree.ts";

type TreeRule = ReturnType<typeof defineRule>;

/** @hime5 vpa-lintframe.test.tree.native */
const NATIVE = new URL("../test-languages/Cargo.toml", import.meta.url).href;

const lastSegment = (word: string): string => pipe(word, Str.split("/"), Arr.lastNonEmpty);

/** @hime5 vpa-lintframe.test.tree.deep */
const DEEP = 300;

/** @hime5 vpa-lintframe.test.tree.not-utf8 */
const NOT_UTF8 = 255;

/** @hime5 vpa-lintframe.test.tree.start */
const START = 0;

/** @hime5 vpa-lintframe.test.tree.own-schema */
const OwnSchema = Schema.Struct({});

/** @hime5 vpa-lintframe.test.tree.linter */
const linter = defineLinter<TreeRule, typeof OwnSchema.fields>({
  files: ["**/*"],
  scope: "file",
  settings: OwnSchema,
  lint: lintTrees({ name: "trees" }),
});

/** @hime5 vpa-lintframe.test.tree.tool */
const trees = defineTool({
  key: "trees",
  manifest: { name: "@vpa-test/trees", version: "0.0.0" },
  module: import.meta.url,
  settings: linter.settings,
  takes: "pathspecs",
  fixes: true,
  check: linter.check,
});

/** @hime5 vpa-lintframe.test.tree.toml */
const toml = nativeLanguage({ native: NATIVE, name: "toml", extensions: ["toml"] });

/** @hime5 vpa-lintframe.test.tree.code */
const code = nativeLanguage({ native: NATIVE, name: "code", extensions: ["ts"] });

/** @hime5 vpa-lintframe.test.tree.ini-kinds */
const INI_KINDS = {
  document: {},
  section: { name: "text" },
  entry: {
    key: "text",
    line: "number",
    before: { optional: "node" },
    quotes: ["none", "doubleQuotes"],
    value: "text",
  },
} as const;

/** @hime5 vpa-lintframe.test.tree.ini */
const ini = nativeLanguage({
  native: NATIVE,
  name: "ini",
  extensions: ["ini", "config.conf"],
  kinds: INI_KINDS,
});

/** @hime5 vpa-lintframe.test.tree.entries */
const entries = defineRule({
  meta: { description: "Describes every entry" },
  language: ini,
  createOnce: (context) => ({
    entry: (node): void => {
      const { key, line, before, quotes, value } = node.data;
      const earlier = pipe(
        Option.fromUndefinedOr(before),
        Option.map((entry) => context.sourceCode.getText(entry)),
        Option.getOrElse(() => "nothing"),
      );
      const above = pipe(
        context.sourceCode.getAncestors(node),
        Arr.map(({ type }) => type),
        Arr.join(">"),
      );
      const message = `${key}=${value} (${quotes}) on ${String(line)} in ${above} after ${earlier}`;
      context.report({ node, message });
    },
  }),
});

/** @hime5 vpa-lintframe.test.tree.order */
const order = defineRule({
  meta: { description: "Names what it goes through" },
  language: ini,
  createOnce: (context) => {
    const seen: string[] = [];
    return {
      before: (): boolean => {
        seen.length = 0;
        return context.filename !== "skipped.ini";
      },
      section: ({ data: { name } }): void => {
        seen.push(`in ${name}`);
      },
      "section:exit": ({ data: { name } }): void => {
        seen.push(`out ${name}`);
      },
      entry: ({ data: { key } }): void => {
        seen.push(key);
      },
      after: (): void => {
        context.report({ message: Arr.join(seen, ", ") });
      },
    };
  },
});

/** @hime5 vpa-lintframe.test.tree.renamed */
const renamed = defineRule({
  meta: { description: "Renames a key" },
  language: ini,
  options: Schema.Struct({ from: Schema.String, to: Schema.String }),
  createOnce: (context) => ({
    entry: ({ start, data: { key } }): void => {
      const { from, to } = context.options;
      if (key === from) {
        const node = { start, end: start + key.length };
        context.report({
          node,
          message: `Write ${to}`,
          fix: (fixer) => fixer.replaceText(node, to),
        });
      }
    },
  }),
});

/** @hime5 vpa-lintframe.test.tree.strings */
const strings = defineRule({
  meta: { description: "Names every string" },
  language: [toml, code],
  createOnce: (context) => ({
    string: (node): void => {
      context.report({ node, message: `toml ${context.sourceCode.getText(node)}` });
    },
    stringLiteral: (node): void => {
      context.report({ node, message: `code ${context.sourceCode.getText(node)}` });
    },
  }),
});

/** @hime5 vpa-lintframe.test.tree.extras */
const extras = defineRule({
  meta: { description: "Tells the nodes that a grammar takes anywhere" },
  language: toml,
  createOnce: (context) => ({
    comment: (node): void => {
      context.report({ node, message: Formatter.format(node.data) });
    },
    string: (node): void => {
      context.report({ node, message: Formatter.format(node.data) });
    },
  }),
});

/** @hime5 vpa-lintframe.test.tree.others */
const others = defineRule({
  meta: { description: "Counts the lines of the other files", readsOtherFiles: true },
  language: ini,
  createOnce: (context) => ({
    after: (): void => {
      const counted = pipe(
        context.filesIn(["other/**"]),
        Arr.map(({ filename, sourceCode }) => `${filename} ${String(sourceCode.lines.length)}`),
      );
      context.report({ message: Arr.join(counted, ", ") });
    },
  }),
});

/** @hime5 vpa-lintframe.test.tree.undeclared */
const undeclared = defineRule({
  meta: { description: "Reads other files and does not say so" },
  language: ini,
  createOnce: (context) => ({
    after: (): void => {
      context.filesIn(["**"]);
    },
  }),
});

/** @hime5 vpa-lintframe.test.tree.early */
const early = defineRule({
  meta: { description: "Asks for the file too early" },
  language: ini,
  createOnce: ({ filename, report }) => ({
    after: (): void => {
      report({ message: filename });
    },
  }),
});

/** @hime5 vpa-lintframe.test.tree.local */
const local = { rules: { entries, order, renamed, strings, extras, others, undeclared, early } };

type Settings = (typeof trees)["settings"]["Type"];

type Rules = NonNullable<Settings["rules"]>;

const settingsOf = (rules: Rules): Settings => ({
  plugins: { local, native: { native: NATIVE } },
  rules,
});

type Findings = Effect.Success<ReturnType<typeof lintFiles>>;

const shown = (findings: Findings): readonly string[] =>
  pipe(
    findings,
    Arr.map(
      ({ file, line, column, rule, message }) =>
        `${file}:${String(line)}:${String(column)} ${rule} ${message}`,
    ),
  );

const found = (
  files: Readonly<Record<string, string | Uint8Array>>,
  rules: Rules,
): Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
> => pipe(lintFiles(trees, { files, settings: settingsOf(rules) }), Effect.map(shown));

layer(fixtureLayer)("the trees of a linter and a handwritten parser", (it) => {
  it.effect("gives a rule the values, the links and the places of a handwritten parser", () =>
    Effect.gen(function* values() {
      const files = { "a.ini": 'é=1\r\n[s]\r\nb="x\\ny"\r\n', "app/b.config.conf": "c=2\n" };
      const problems = yield* found(files, { "local/entries": "error" });

      expect(problems).toMatchInlineSnapshot(`
        [
          "a.ini:1:1 local/entries é=1 (none) on 1 in document after nothing",
          "a.ini:3:1 local/entries b="x
        y" (doubleQuotes) on 3 in document>section after é=1",
          "app/b.config.conf:1:1 local/entries c=2 (none) on 1 in document after nothing",
        ]
      `);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and the order of a walk", (it) => {
  it.effect("calls before, the nodes in order and after, and skips a file", () =>
    Effect.gen(function* inOrder() {
      const files = { "a.ini": "x=1\n[s]\ny=2\n[t]\n", "b.ini": "z=3\n", "skipped.ini": "x=1\n" };
      const problems = yield* found(files, { "local/order": "error" });

      expect(problems).toMatchInlineSnapshot(`
        [
          "a.ini:1:1 local/order x, in s, y, out s, in t, out t",
          "b.ini:1:1 local/order z",
        ]
      `);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and two parsers", (it) => {
  it.effect("runs one rule on the trees of two parsers and only on their files", () =>
    Effect.gen(function* two() {
      const files = {
        "a.toml": 'k = "v"\n',
        "b.ts": 'const k: string = f("v");\n',
        "c.txt": '"v"',
      };
      const problems = yield* found(files, { "local/strings": "error" });

      expect(problems).toMatchInlineSnapshot(`
        [
          "a.toml:1:5 local/strings toml "v"",
          "b.ts:1:21 local/strings code "v"",
        ]
      `);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and a grammar of tree-sitter", (it) => {
  it.effect("marks the nodes that the grammar takes anywhere", () =>
    Effect.gen(function* marked() {
      const problems = yield* found({ "a.toml": 'k = "v" # why\n' }, { "local/extras": "error" });

      expect(problems).toMatchInlineSnapshot(`
        [
          "a.toml:1:5 local/extras {"field":undefined,"extra":false,"missing":false}",
          "a.toml:1:9 local/extras {"field":undefined,"extra":true,"missing":false}",
        ]
      `);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and rules in Rust", (it) => {
  it.effect("runs the rules in Rust next to the rules in TypeScript", () =>
    Effect.gen(function* rust() {
      const files = {
        "a.toml": 'k = "http://v"\n',
        "b.toml": "k = \n",
        "c.ini": "[a]\n[b]\n",
        "d.ini": "what\n",
      };
      const rules: Rules = {
        "local/strings": "error",
        "native/https-only": "error",
        "native/one-section": "error",
      };
      const problems = yield* found(files, rules);

      expect(problems).toMatchInlineSnapshot(`
        [
          "a.toml:1:5 native/https-only Write https",
          "a.toml:1:5 local/strings toml "http://v"",
          "b.toml:1:1 trees/syntax The text from here on does not follow the grammar",
          "c.ini:2:1 native/one-section Move this section to its own file",
          "d.ini:1:1 native/one-section Write an entry as key=value",
        ]
      `);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and broken files", (it) => {
  it.effect("reports what a parser cannot read at its place", () =>
    Effect.gen(function* unread() {
      const files = {
        "bad.ini": "a=1\né\n",
        "bad.toml": "a = 1\nb = = 2\n",
        "deep.toml": `a = ${pipe("[", Str.repeat(DEEP))}${pipe("]", Str.repeat(DEEP))}\n`,
        "not-utf8.ini": new Uint8Array([NOT_UTF8]),
        "good.ini": "a=1\n",
      };
      const rules: Rules = { "local/entries": "error", "local/strings": "error" };
      const problems = yield* found(files, rules);

      expect(problems).toMatchInlineSnapshot(`
        [
          "bad.ini:2:1 trees/syntax Write an entry as key=value",
          "bad.toml:2:3 trees/syntax The text from here on does not follow the grammar",
          "deep.toml:1:255 trees/syntax The file has too many brackets",
          "good.ini:1:1 local/entries a=1 (none) on 1 in document after nothing",
          "not-utf8.ini:1:1 trees/syntax The file is not valid UTF-8, so it cannot be read",
        ]
      `);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and fixes", (it) => {
  it.effect("places a fix in the file as it was written", () =>
    Effect.gen(function* fixes() {
      const written = "é=1\r\n😀=1\r\nold=2\r\n";
      const files = { "a.ini": `\uFEFF${written}` };
      const settings = settingsOf({ "local/renamed": ["error", { from: "old", to: "new" }] });
      const findings = yield* lintFiles(trees, { files, settings });
      const fixed = pipe(
        findings,
        Arr.map(({ fix }) =>
          pipe(
            Option.fromUndefinedOr(fix),
            Option.map(({ start, end, text }) => {
              const before = pipe(written, Str.slice(START, start));
              return `${before}${text}${pipe(written, Str.slice(end))}`;
            }),
            Option.getOrThrow,
          ),
        ),
      );

      expect(fixed).toStrictEqual(["é=1\r\n😀=1\r\nnew=2\r\n"]);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and other files", (it) => {
  it.effect("reads other files for a rule that says so", () =>
    Effect.gen(function* reads() {
      const repository = yield* testRepository(trees, {
        "a.ini": "",
        "other/b.ini": "x=1\ny=2\n",
        "other/c.toml": "",
        "other/d.ini": "what\n",
      });
      const settings = settingsOf({ "local/others": "error" });
      const first = yield* repository.lint(settings, ["a.ini"]);
      yield* repository.write({ "other/b.ini": "x=1\n" });
      const second = yield* repository.lint(settings, ["a.ini"]);

      expect([shown(first), shown(second)]).toMatchInlineSnapshot(`
        [
          [
            "a.ini:1:1 local/others other/b.ini 3",
          ],
          [
            "a.ini:1:1 local/others other/b.ini 2",
          ],
        ]
      `);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and undeclared reads", (it) => {
  it.effect("fails a rule that reads other files and does not say so", () =>
    Effect.gen(function* refuses() {
      const failure = yield* Effect.flip(found({ "a.ini": "" }, { "local/undeclared": "error" }));

      expect(failure.message).toMatchInlineSnapshot(`
        "local/undeclared が a.ini で失敗した: VpaError: local/undeclared はほかのファイルを読む。meta に readsOtherFiles: true を書く
          書かないと、ほかのファイルが変わっても前の指摘が残る"
      `);
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and an early context", (it) => {
  it.effect("fails a rule that asks for the file before there is one", () =>
    Effect.gen(function* refuses() {
      const failure = yield* Effect.flip(found({ "a.ini": "" }, { "local/early": "error" }));

      expect(failure.message).toMatchInlineSnapshot(
        `"local/early が失敗した: VpaError: createOnce の中で使える context は options だけ。ほかは、節を受け取る関数の中で context から読む"`,
      );
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and a parser that breaks", (it) => {
  it.effect("names the file on which a parser breaks", () =>
    Effect.gen(function* breaks() {
      const files = { "a.ini": "break the parser\n" };
      const failure = yield* Effect.flip(found(files, { "local/entries": "error" }));

      expect(pipe(failure.message, Str.split("/"), Arr.lastNonEmpty)).toMatchInlineSnapshot(
        `"libvpa_lintframe_test_languages.so failed: Error: a.ini: the ini parser broke"`,
      );
    }),
  );
});

layer(fixtureLayer)("the trees of a linter and a language written wrong", (it) => {
  it.effect("fails when a language is written otherwise than its parser says", () =>
    Effect.gen(function* misfits() {
      const wrong = nativeLanguage({
        native: NATIVE,
        name: "ini",
        extensions: ["ini"],
        kinds: { document: {}, section: { name: "number" }, comment: {} },
      });
      const unknown = nativeLanguage({ native: NATIVE, name: "xml", extensions: ["xml"] });
      const failures = yield* Effect.forEach(
        [wrong, unknown],
        (language) => {
          const rule = defineRule({
            meta: { description: "Does nothing" },
            language,
            createOnce: () => ({}),
          });
          const settings = {
            plugins: { local: { rules: { rule } } },
            rules: { "local/rule": "error" },
          } as const;
          return Effect.flip(lintFiles(trees, { files: { "a.ini": "" }, settings }));
        },
        { concurrency: 1 },
      );
      const messages = pipe(
        failures,
        Arr.map(({ message }) =>
          pipe(message, Str.split(" "), Arr.map(lastSegment), Arr.join(" ")),
        ),
      );

      expect(messages).toMatchInlineSnapshot(`
        [
          "言語 ini の nativeLanguage が libvpa_lintframe_test_languages.so と合わない
          extensions: config.conf ini
          足すか直す: section: { name: "text" }
          足すか直す: entry: { before: {"optional":"node"}, key: "text", line: "number", quotes: ["none","doubleQuotes"], value: "text" }
          消すか直す: section: { name: "number" }
          消すか直す: comment: {  }",
          "libvpa_lintframe_test_languages.so に言語 xml が無い
          toml
          code
          ini",
        ]
      `);
    }),
  );
});
