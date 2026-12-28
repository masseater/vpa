import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { isTestFile } from "@r_masseater/quinvaro";
import { listGitFiles } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  HashSet,
  Option,
  Path,
  String as Str,
  pipe,
} from "effect";
import { Visitor, parse } from "vite-plus";

import type { Read } from "./fallow-report.ts";

type Finding = Read["results"][number];

type UnreferencedClass = Read["unreferencedClasses"][number];

type ParseResult = Awaited<ReturnType<typeof parse>>;

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-fallow.written-classes.html-module */
const HTML_MODULE = "effect/ui/html";

/** @hime5 vpa-fallow.written-classes.scripts */
const SCRIPTS = pipe(
  SCRIPT_EXTENSIONS,
  Arr.map((extension) => `*${extension}`),
);

const textsIn = ({ program, module }: ParseResult): readonly string[] => {
  const writesHtml = pipe(
    module.staticImports,
    Arr.some(({ moduleRequest }) => moduleRequest.value === HTML_MODULE),
  );
  if (!writesHtml) {
    return [];
  }
  const texts: string[] = [];
  new Visitor({
    Literal: ({ value }): void => {
      if (typeof value === "string") {
        texts.push(value);
      }
    },
    TemplateElement: ({ value }): void => {
      texts.push(value.raw);
    },
  }).visit(program);
  return texts;
};

const wordsOf = (texts: readonly string[]): readonly string[] =>
  pipe(texts, Arr.flatMap(Str.split(/\s+/u)));

const wordsIn = (file: string, source: string): Effect.Effect<readonly string[]> => {
  if (!Str.includes(HTML_MODULE)(source)) {
    return Effect.succeed([]);
  }
  return pipe(
    Effect.promise(() => parse(file, source)),
    Effect.map(textsIn),
    Effect.map(wordsOf),
  );
};

const writtenWords = (
  root: string,
): Effect.Effect<HashSet.HashSet<string>, ToolError, ToolServices> =>
  Effect.gen(function* words() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* listGitFiles(root, SCRIPTS);
    const read = yield* Effect.forEach(
      pipe(
        files,
        Arr.filter((file) => !isTestFile(file)),
      ),
      (file) =>
        Effect.flatMap(fs.readFileString(path.join(root, file)), (source) => wordsIn(file, source)),
      { concurrency: "unbounded" },
    );
    return HashSet.fromIterable(Arr.flatten(read));
  });

const classOf =
  (unreferenced: readonly UnreferencedClass[]) =>
  ({ file, message }: Finding): Option.Option<string> =>
    pipe(
      unreferenced,
      Arr.findFirst((unused) => unused.file === file && unused.message === message),
      Option.map(({ name }) => name),
    );

/** @internal */
export const withoutWrittenClasses = (
  root: string,
  reads: readonly Read[],
  findings: readonly Finding[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.gen(function* unwritten() {
    const nameOf = pipe(
      reads,
      Arr.flatMap(({ unreferencedClasses }) => unreferencedClasses),
      classOf,
    );
    const isAboutClass = (finding: Finding): boolean => Option.isSome(nameOf(finding));
    if (!pipe(findings, Arr.some(isAboutClass))) {
      return findings;
    }
    const words = yield* writtenWords(root);
    const isWritten = (name: string): boolean => HashSet.has(words, name);
    return pipe(
      findings,
      Arr.filter((finding) => !Option.exists(nameOf(finding), isWritten)),
    );
  });
