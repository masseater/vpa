import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Array as Arr, Effect, FileSystem, Option, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { fieldIn, json, markdown, scalarIn, yaml } from "#/readers/index.ts";
import { lintFiles } from "#/testing.ts";
import { defineRule } from "#/tree.ts";

import { definePlugin, treelint } from "./linter.ts";

type Rules = NonNullable<ReturnType<typeof treelint>["settings"]["Type"]["rules"]>;

/** @hime5 vpa-lintframe.treelint.test.lint.not-utf8 */
const NOT_UTF8 = 255;

/** @hime5 vpa-lintframe.treelint.test.lint.key */
const KEY = 1;

/** @hime5 vpa-lintframe.treelint.test.lint.quoted */
const QUOTED = 1;

/** @hime5 vpa-lintframe.treelint.test.lint.scalars */
const scalars = defineRule({
  meta: { description: "Names every scalar" },
  language: [json(), yaml()],
  createOnce: ({ report }) => ({
    scalar: (node): void => {
      report({ node, message: `${node.data.style} ${node.data.value}` });
    },
  }),
});

/** @hime5 vpa-lintframe.treelint.test.lint.aliases */
const aliases = defineRule({
  meta: { description: "Follows every alias" },
  language: [json(), yaml()],
  createOnce: ({ report }) => ({
    alias: (node): void => {
      const target = pipe(
        scalarIn(node),
        Option.getOrElse(() => "nothing"),
      );
      report({ node, message: `${node.data.name} is ${target}` });
    },
  }),
});

/** @hime5 vpa-lintframe.treelint.test.lint.headings */
const headings = defineRule({
  meta: { description: "Gives the level of every heading" },
  language: markdown(),
  createOnce: (context) => ({
    "heading:exit": (node): void => {
      context.report({
        node,
        message: `${String(node.data.level)} ${context.sourceCode.getText(node)}`,
      });
    },
  }),
});

/** @hime5 vpa-lintframe.treelint.test.lint.renamed */
const renamed = defineRule({
  meta: { description: "Renames a key" },
  language: [json(), yaml()],
  options: Schema.Struct({ from: Schema.String, to: Schema.String }),
  createOnce: ({ options: { from, to }, report }) => ({
    pair: ({ children }): void => {
      for (const key of pipe(children, Arr.take(KEY))) {
        if (pipe(scalarIn(key), Option.contains(from))) {
          const { start, end } = key;
          report({ node: key, message: `Write ${to}`, fix: () => ({ start, end, text: to }) });
        }
      }
    },
  }),
});

/** @hime5 vpa-lintframe.treelint.test.lint.others */
const others = defineRule({
  meta: { description: "Reads the names in other files", readsOtherFiles: true },
  language: [json(), yaml()],
  createOnce: ({ filesIn, report }) => ({
    document: (): void => {
      const names = pipe(
        filesIn(["other/*.json"]),
        Arr.flatMap(({ filename, sourceCode }) =>
          pipe(
            Arr.head(sourceCode.ast.children),
            Option.flatMap(fieldIn("name")),
            Option.flatMap(scalarIn),
            Option.map((name) => `${filename} ${name}`),
            Option.toArray,
          ),
        ),
      );
      report({ message: pipe(names, Arr.join(", ")) });
    },
  }),
});

/** @hime5 vpa-lintframe.treelint.test.lint.undeclared */
const undeclared = defineRule({
  meta: { description: "Reads other files and does not say so" },
  language: [json(), yaml()],
  createOnce: ({ filesIn }) => ({
    document: (): void => {
      filesIn(["**"]);
    },
  }),
});

/** @hime5 vpa-lintframe.treelint.test.lint.local */
const local = definePlugin({
  rules: { scalars, aliases, headings, renamed, others, undeclared },
});

type Found = Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
>;

const found = (
  files: Readonly<Record<string, string | Uint8Array>>,
  rules: Rules,
  selected: readonly string[] = [],
): Found =>
  pipe(
    lintFiles(treelint(), { files, settings: { plugins: { local }, rules }, selected }),
    Effect.map(
      Arr.map(
        ({ file, line, column, message }) => `${file}:${String(line)}:${String(column)} ${message}`,
      ),
    ),
  );

layer(nodeServices)("treelint and files", (it) => {
  it.effect("reads JSON, JSON with comments and YAML into one tree", () =>
    Effect.gen(function* read() {
      const files = {
        "a.json": '{\n  "é": [1, "x\\n"] }\n',
        "b.jsonc": "// note\n[true,]\n",
        "c.yaml": "---\nkey: 'it''s'\n---\nmore\n",
        "d.yml": "- é: |\n    text\n",
      };
      const problems = yield* found(files, { "local/scalars": "error" });

      expect(problems).toStrictEqual([
        "a.json:2:3 doubleQuoted é",
        "a.json:2:9 plain 1",
        "a.json:2:12 doubleQuoted x\n",
        "b.jsonc:2:2 plain true",
        "c.yaml:2:1 plain key",
        "c.yaml:2:6 singleQuoted it's",
        "c.yaml:4:1 plain more",
        "d.yml:1:3 plain é",
        "d.yml:1:6 literal text\n",
      ]);
    }),
  );

  it.effect("starts from the command that this package puts in its bin", () =>
    Effect.gen(function* command() {
      const fs = yield* FileSystem.FileSystem;
      const file = pipe(
        treelint().task.command,
        Str.split('"'),
        Arr.get(QUOTED),
        Option.getOrElse(() => "nothing"),
      );

      const exists = yield* fs.exists(file);

      expect(exists).toBe(true);
    }),
  );

  it.effect("gives an alias the node it points to", () =>
    Effect.gen(function* follow() {
      const files = { "a.yaml": "a: &one 1\nb: *one\n" };
      const problems = yield* found(files, { "local/aliases": "error" });

      expect(problems).toStrictEqual(["a.yaml:2:4 one is 1"]);
    }),
  );
});

layer(nodeServices)("treelint and places", (it) => {
  it.effect("runs Markdown rules on Markdown only", () =>
    Effect.gen(function* markdownOnly() {
      const files = { "a.md": "---\ntitle: x\n---\n\n# One\n\n## Two\n", "b.json": "{}" };
      const problems = yield* found(files, { "local/headings": "error", "local/scalars": "error" });

      expect(problems).toStrictEqual(["a.md:5:1 1 # One\n", "a.md:7:1 2 ## Two\n"]);
    }),
  );

  it.effect("reports what it cannot read at its place", () =>
    Effect.gen(function* broken() {
      const files = {
        "a.json": '{\n  "a" 1 }',
        "b.yaml": "a: [1\n",
        "c.json": Uint8Array.of(NOT_UTF8),
      };
      const problems = yield* found(files, { "local/scalars": "error" });

      expect(problems).toMatchInlineSnapshot(`
        [
          "a.json:2:7 Expected colon after the string or word in object property",
          "b.yaml:2:1 expected ',' or ']'",
          "c.json:1:1 The file is not valid UTF-8, so it cannot be read",
        ]
      `);
    }),
  );
});

layer(nodeServices)("treelint and fixes", (it) => {
  it.effect("places a fix in UTF-16 units", () =>
    Effect.gen(function* fix() {
      const findings = yield* lintFiles(treelint(), {
        files: { "a.json": '{ "😀é": 1, "old": 2 }' },
        settings: {
          plugins: { local },
          rules: { "local/renamed": ["error", { from: "old", to: '"new"' }] },
        },
      });

      expect(findings).toMatchInlineSnapshot(`
        [
          {
            "column": 13,
            "file": "a.json",
            "fix": {
              "end": 17,
              "start": 12,
              "text": ""new"",
            },
            "length": 5,
            "line": 1,
            "message": "Write "new"",
            "rule": "local/renamed",
          },
        ]
      `);
    }),
  );
});

layer(nodeServices)("treelint and other files", (it) => {
  it.effect("reads other files for a rule that says so", () =>
    Effect.gen(function* read() {
      const files = { "a.json": "{}", "other/b.json": '{"name":"b"}', "other/c.yaml": "name: c" };
      const problems = yield* found(files, { "local/others": "error" }, ["a.json"]);

      expect(problems).toStrictEqual(["a.json:1:1 other/b.json b"]);
    }),
  );

  it.effect("fails a rule that reads other files and does not say so", () =>
    Effect.gen(function* refuse() {
      const failure = yield* Effect.flip(
        found({ "a.json": "{}" }, { "local/undeclared": "error" }),
      );

      expect(String(failure)).toContain("readsOtherFiles: true を書く");
    }),
  );
});
