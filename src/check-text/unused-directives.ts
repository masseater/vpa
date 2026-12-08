import type { TextlintKernelFilterRule, TextlintMessage, TextlintResult } from "@textlint/kernel";
import { Array as Arr, Match, Option, String as Str, pipe } from "effect";

/** A textlint filter rule's function, which the recorder wraps to watch its suppressions. */
export type Reporter = TextlintKernelFilterRule["rule"];

/** Extracts the first parameter type of a function type. */
type FirstParameter<Fn> = Fn extends (first: infer First, ...rest: readonly never[]) => unknown
  ? First
  : never;

/** Rule context textlint passes to a filter rule. */
type Context = FirstParameter<Reporter>;

/** Character offsets in a file that a disable comment covers. */
export type Range = readonly [start: number, end: number];

/**
 * Rule id a disable comment gets when it names no rule, matching messages of every rule.
 * @hime5 vite-plus-adopt.unused-directives.wildcard
 */
const WILDCARD = "*";

/**
 * Offset that turns a zero-based column into the one-based column reported to the user.
 * @hime5 vite-plus-adopt.unused-directives.first-column
 */
const FIRST = 1;

/**
 * Index of the start offset in a range and the start of the text.
 * @hime5 vite-plus-adopt.unused-directives.start
 */
const START = 0;

/**
 * A range a comment switching textlint off asked to hide, with the rule it names and where the comment
 * sits.
 */
export interface Ignored {
  readonly file: string;
  readonly range: Range;
  readonly ruleId: string;
  readonly line: number;
  readonly column: number;
}

/** Wrapper for filter rules that remembers every range they asked textlint to hide. */
export interface Recording {
  readonly wrap: (reporter: Reporter) => Reporter;
  readonly ignored: () => readonly Ignored[];
}

/** A comment switching textlint off that hides nothing, with its place and the message to report. */
export interface Unused {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

/** Turns a character offset into a one-based line and column. */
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

/** Reads the rule a suppression names, or the wildcard when it names none. */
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

/** Copies a rule context but routes suppressions through a different handler. */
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

/** Starts recording the suppressions that wrapped filter rules make while textlint runs. */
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

/** Tells whether a recorded suppression covers a message of the rule it names. */
const suppresses = (ignored: Ignored, message: TextlintMessage): boolean => {
  const [start, end] = ignored.range;
  const [from, to] = message.range;
  return (
    start <= from && to <= end && (ignored.ruleId === WILDCARD || ignored.ruleId === message.ruleId)
  );
};

/**
 * Words the finding for a disable comment that hides no message, naming its rule when it has one.
 */
const unusedMessage = (ignored: Ignored): string =>
  Match.value(ignored.ruleId).pipe(
    Match.when(WILDCARD, () => "This textlint-disable comment hides no message."),
    Match.orElse((ruleId) => `This textlint-disable comment hides no message of ${ruleId}.`),
  );

/** Messages found before filtering together with the suppressions that were recorded. */
export interface UnusedInput {
  readonly unfiltered: readonly TextlintResult[];
  readonly ignored: readonly Ignored[];
}

/** Finds the disable comments that hid no message the unfiltered run reported. */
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

/** Lists each file that has at least one disable comment. */
export const filesWithDirectives = (ignored: readonly Ignored[]): readonly string[] =>
  pipe(
    ignored,
    Arr.map(({ file }) => file),
    Arr.dedupe,
  );
