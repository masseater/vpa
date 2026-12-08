import type { TextlintKernelFilterRule, TextlintMessage, TextlintResult } from "@textlint/kernel";
import { Array as Arr, Match, Option, String as Str, pipe } from "effect";

/** @hime5 vite-plus-adopt.unused-directives.reporter */
export type Reporter = TextlintKernelFilterRule["rule"];

type FirstParameter<Fn> = Fn extends (first: infer First, ...rest: readonly never[]) => unknown
  ? First
  : never;

/** @hime5 vite-plus-adopt.unused-directives.context */
type Context = FirstParameter<Reporter>;

/** @hime5 vite-plus-adopt.unused-directives.range */
export type Range = readonly [start: number, end: number];

/** @hime5 vite-plus-adopt.unused-directives.wildcard */
const WILDCARD = "*";

/** @hime5 vite-plus-adopt.unused-directives.first-column */
const FIRST = 1;

/** @hime5 vite-plus-adopt.unused-directives.start */
const START = 0;

/** @hime5 vite-plus-adopt.unused-directives.ignored */
export interface Ignored {
  readonly file: string;
  readonly range: Range;
  readonly ruleId: string;
  readonly line: number;
  readonly column: number;
}

/** @hime5 vite-plus-adopt.unused-directives.recording */
export interface Recording {
  readonly wrap: (reporter: Reporter) => Reporter;
  readonly ignored: () => readonly Ignored[];
}

/** @hime5 vite-plus-adopt.unused-directives.unused */
export interface Unused {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

const positionOf = (text: string, index: number): Pick<Ignored, "line" | "column"> => {
  const before = pipe(text, Str.slice(START, index), Str.split("\n"));
  return {
    line: before.length,
    column:
      pipe(
        Arr.last(before),
        Option.getOrElse(() => ""),
        Str.length,
      ) + FIRST,
  };
};

const ruleIdOf = (optional: Readonly<Record<string, unknown>> | undefined): string =>
  Match.value(
    pipe(
      Option.fromNullishOr(optional),
      Option.flatMap((given) => Option.fromNullishOr(given["ruleId"])),
      Option.getOrUndefined,
    ),
  ).pipe(
    Match.when(Match.string, (ruleId) => ruleId),
    Match.orElse(() => WILDCARD),
  );

const delegating = (context: Context, shouldIgnore: Context["shouldIgnore"]): Context => ({
  id: context.id,
  Syntax: context.Syntax,
  severity: context.severity,
  RuleError: context.RuleError,
  locator: context.locator,
  getFilePath: () => context.getFilePath(),
  getSource: (...args) => context.getSource(...args),
  getConfigBaseDir: () => context.getConfigBaseDir(),
  shouldIgnore,
});

export const recording = (): Recording => {
  const found: Ignored[] = [];
  return {
    wrap: (reporter) => (context, options) =>
      reporter(
        delegating(context, (range, optional) => {
          const file = pipe(
            Option.fromNullishOr(context.getFilePath()),
            Option.getOrElse(() => ""),
          );
          found.push({
            file,
            range,
            ruleId: ruleIdOf(optional),
            ...positionOf(context.getSource(), range[START]),
          });
          context.shouldIgnore(range, optional);
        }),
        options,
      ),
    ignored: () => found,
  };
};

const suppresses = (ignored: Ignored, message: TextlintMessage): boolean => {
  const [start, end] = ignored.range;
  const [from, to] = message.range;
  return (
    start <= from && to <= end && (ignored.ruleId === WILDCARD || ignored.ruleId === message.ruleId)
  );
};

const unusedMessage = (ignored: Ignored): string =>
  Match.value(ignored.ruleId).pipe(
    Match.when(WILDCARD, () => "This textlint-disable comment hides no message."),
    Match.orElse((ruleId) => `This textlint-disable comment hides no message of ${ruleId}.`),
  );

/** @hime5 vite-plus-adopt.unused-directives.unused-input */
export interface UnusedInput {
  readonly unfiltered: readonly TextlintResult[];
  readonly ignored: readonly Ignored[];
}

export const unusedIn = ({ unfiltered, ignored }: UnusedInput): readonly Unused[] =>
  pipe(
    ignored,
    Arr.filter(
      (entry) =>
        !pipe(
          unfiltered,
          Arr.filter((result) => result.filePath === entry.file),
          Arr.flatMap((result) => result.messages),
          Arr.some((message) => suppresses(entry, message)),
        ),
    ),
    Arr.map(({ file, line, column, ...entry }) => ({
      file,
      line,
      column,
      message: unusedMessage({ file, line, column, ...entry }),
    })),
  );

export const filesWithDirectives = (ignored: readonly Ignored[]): readonly string[] =>
  pipe(
    ignored,
    Arr.map(({ file }) => file),
    Arr.dedupe,
  );
