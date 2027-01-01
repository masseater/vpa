import type { mergeOutcomes } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Effect } from "effect";

import type { Fix, Languages, Opened, OpenedAs, TreeFile } from "#/read-trees/index.ts";
import type { Document } from "#/tree/index.ts";

import type { OpenFile, Report, Rule, RuleReading } from "./rule.ts";
import { visit } from "./visit.ts";

/** @internal */
export type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @internal */
export type ActiveRule<Given> = Omit<
  Effect.Success<ReturnType<ReturnType<typeof defineLinter>["resolve"]>>[number],
  "rule"
> &
  Readonly<{ rule: Given }>;

/** @hime5 vpa-treelint.run.start */
const START = { start: 0, end: 0 };

/**
 * @hime5 vpa-treelint.run.run-input
 * @internal
 */
export interface RunInput {
  readonly file: TreeFile;
  readonly active: ActiveRule<Rule>;
  readonly filesIn: (globs: readonly string[]) => readonly TreeFile[];
  readonly placeFixes: (fixes: readonly Fix[]) => readonly Fix[];
}

const openFileOf = <Data>(filename: string, document: Document<Data>): OpenFile<Data> => ({
  filename,
  get text(): string {
    return document.text;
  },
  get frontMatter(): string {
    return document.frontMatter;
  },
  root: document.root,
  textOf: document.textOf,
  positionOf: document.positionOf,
});

const findingsOf = <Data>(
  { file, active, placeFixes }: RunInput,
  document: Document<Data>,
  reported: readonly Report[],
): readonly Finding[] => {
  const fixes = pipe(
    reported,
    Arr.flatMap(({ fix }) => Option.toArray(Option.fromNullishOr(fix))),
  );
  const placed = Arr.match(fixes, {
    onEmpty: () => new Map<Fix | undefined, Fix>(),
    onNonEmpty: (given) => new Map<Fix | undefined, Fix>(Arr.zip(given, placeFixes(given))),
  });
  return pipe(
    reported,
    Arr.map(({ message, node = START, fix }): Finding => {
      const { line, column } = document.positionOf(node.start);
      const [shown] = pipe(document.textOf(node), Str.split("\n"));
      return {
        file: file.path,
        line,
        column,
        length: shown.length,
        rule: active.id,
        message,
        fix: placed.get(fix),
      };
    }),
  );
};

const isOpenedAs =
  <Reads extends keyof Languages>(reads: Reads) =>
  (opened: Opened): opened is Opened & OpenedAs<Reads> =>
    opened.reads === reads;

const isReading =
  <Reads extends keyof Languages>(reads: Reads) =>
  (active: ActiveRule<Rule>): active is ActiveRule<Rule & RuleReading<Reads>> =>
    active.rule.reads === reads;

const othersIn = <Reads extends keyof Languages>(
  reads: Reads,
  files: readonly TreeFile[],
): readonly OpenFile<Languages[Reads]>[] =>
  pipe(
    files,
    Arr.flatMap(({ path, opened }) =>
      pipe(
        opened,
        Option.filter(isOpenedAs(reads)),
        Option.map(({ document }) => openFileOf<Languages[Reads]>(path, document)),
        Option.toArray,
      ),
    ),
  );

const findingsAs =
  (input: RunInput) =>
  <Reads extends keyof Languages>({ reads, document }: OpenedAs<Reads>): readonly Finding[] => {
    const reported: Report[] = [];
    const { active, file, filesIn } = input;
    if (isReading(reads)(active)) {
      const visitors = active.rule.create({
        ...openFileOf<Languages[Reads]>(file.path, document),
        options: active.options,
        filesIn: (globs) => othersIn(reads, filesIn(globs)),
        report: (report) => {
          reported.push(report);
        },
      });
      visit(document, visitors);
    }
    return findingsOf(input, document, reported);
  };

/** @internal */
export const runRule = (input: RunInput): readonly Finding[] =>
  pipe(
    input.file.opened,
    Option.match({
      onNone: () => [],
      onSome: (opened) => {
        const run = findingsAs(input);
        if (opened.reads === "markdown") {
          return run(opened);
        }
        return run(opened);
      },
    }),
  );
