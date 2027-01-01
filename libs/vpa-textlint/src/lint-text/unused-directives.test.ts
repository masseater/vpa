import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Equal,
  Option,
  Order,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { array, constantFrom, integer, record } from "fast-check";

import { directivesIn, unusedIn } from "./unused-directives.ts";
import type { Raised } from "./unused-directives.ts";

type Message = Raised["messages"][number];

/** @hime5 vpa-textlint.test.unused-directives.span */
interface Span {
  readonly rule: string;
  readonly from: number;
  readonly size: number;
}

/** @hime5 vpa-textlint.test.unused-directives.comment */
interface Comment extends Span {
  readonly filter: string;
}

/** @hime5 vpa-textlint.test.unused-directives.linted-file */
interface LintedFile {
  readonly file: string;
  readonly found: readonly Span[];
  readonly comments: readonly Comment[];
}

/** @hime5 vpa-textlint.test.unused-directives.runs */
const RUNS = 300;

/** @hime5 vpa-textlint.test.unused-directives.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-textlint.test.unused-directives.authority */
const AUTHORITY =
  "libs/vpa-textlint/skills/lint-prose/references/textlint.md, Turn a module on by name";

/** @hime5 vpa-textlint.test.unused-directives.reported */
const REPORTED = "reported";

/** @hime5 vpa-textlint.test.unused-directives.one */
const ONE = 1;

/** @hime5 vpa-textlint.test.unused-directives.every-rule */
const EVERY_RULE = "*";

/** @hime5 vpa-textlint.test.unused-directives.comments-filter */
const COMMENTS_FILTER = ["comments", "textlint-filter-rule-comments"];

/** @hime5 vpa-textlint.test.unused-directives.other-filters */
const OTHER_FILTERS = ["allowlist", "@scope/textlint-filter-rule-comments"];

/** @hime5 vpa-textlint.test.unused-directives.line */
const LINE = "a line of words";

/** @hime5 vpa-textlint.test.unused-directives.offset */
const offsetArb = integer({ min: 0, max: 4 });

/** @hime5 vpa-textlint.test.unused-directives.span-arb */
const spanArb = record({
  rule: constantFrom("one/a", "two/b"),
  from: offsetArb,
  size: offsetArb,
});

/** @hime5 vpa-textlint.test.unused-directives.comment-arb */
const commentArb = record({
  rule: constantFrom("one/a", "two/b", EVERY_RULE),
  from: offsetArb,
  size: offsetArb,
  filter: constantFrom(...COMMENTS_FILTER, ...OTHER_FILTERS),
});

/** @hime5 vpa-textlint.test.unused-directives.passes-arb */
const passesArb = array(
  record({
    file: constantFrom("a.md", "b.md"),
    found: array(spanArb, { maxLength: 3 }),
    comments: array(commentArb, { maxLength: 3 }),
  }),
  { maxLength: 3 },
);

/** @hime5 vpa-textlint.test.unused-directives.passes */
type Passes = readonly LintedFile[];

const messageAt = ({ rule, from, size }: Span): Message => ({
  ruleId: rule,
  range: [from, from + size],
});

const ignoreAt = (comment: Comment): Message => {
  const ignore = {
    ...messageAt(comment),
    ruleId: comment.filter,
    ignoringRuleId: comment.rule,
  };
  return ignore;
};

/** @hime5 vpa-textlint.test.unused-directives.said-of-every-rule */
const SAID_OF_EVERY_RULE: Readonly<Record<string, string>> = {
  [EVERY_RULE]: "This textlint-disable comment hides no message.",
};

const saidOf = (rule: string): string =>
  pipe(
    SAID_OF_EVERY_RULE,
    Rec.get(rule),
    Option.getOrElse(() => `This textlint-disable comment hides no message of ${rule}.`),
  );

const textOf = (file: string, place: string, rule: string): string =>
  Arr.join(["unused-directive", file, place, saidOf(rule)], " | ");

const hiddenBy =
  (comment: Comment) =>
  (span: Span): boolean =>
    comment.from <= span.from &&
    span.from + span.size <= comment.from + comment.size &&
    Arr.contains([EVERY_RULE, span.rule], comment.rule);

const sorted = (texts: readonly string[]): readonly string[] =>
  pipe(
    texts,
    Arr.sortWith((text) => text, Order.String),
  );

const expectedReports = (passes: Passes): readonly string[] =>
  pipe(
    passes,
    Arr.flatMap(({ file, found, comments }) =>
      pipe(
        comments,
        Arr.filter(({ filter }) => Arr.contains(COMMENTS_FILTER, filter)),
        Arr.map((comment) => ({
          text: textOf(file, `1:${String(comment.from + ONE)}`, comment.rule),
          isUsed: pipe(found, Arr.some(hiddenBy(comment))),
        })),
      ),
    ),
    Arr.groupBy(({ text }) => text),
    Rec.filter(
      (same) =>
        !pipe(
          same,
          Arr.some(({ isUsed }) => isUsed),
        ),
    ),
    Rec.keys,
    sorted,
  );

const reportsOf = (findings: ReturnType<typeof unusedIn>): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ rule, file, line, column, message }) =>
      Arr.join([rule, file, `${String(line)}:${String(column)}`, message], " | "),
    ),
    sorted,
  );

const reportedIn = (passes: Passes): readonly string[] =>
  pipe(
    passes,
    Arr.map(({ file, found, comments }) =>
      directivesIn({
        file,
        text: LINE,
        messages: [...pipe(found, Arr.map(messageAt)), ...pipe(comments, Arr.map(ignoreAt))],
      }),
    ),
    unusedIn,
    reportsOf,
  );

const observing =
  <Given>(read: (given: Given) => unknown) =>
  (given: Given, observe: (checkpoint: string, value: unknown) => void): Promise<void> =>
    Effect.sync(() => read(given)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(REPORTED, value);
        }),
      ),
      Effect.runPromise,
    );

const valueIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.head,
    Option.getOrElse(() => "nothing observed"),
  );

/** @hime5 vpa-textlint.test.unused-directives.comment-a */
const COMMENT: Comment = { rule: "one/a", from: 1, size: 2, filter: "comments" };

/** @hime5 vpa-textlint.test.unused-directives.inside */
const INSIDE: Span = { rule: "one/a", from: 1, size: 2 };

const linted = (comment: Comment, found: readonly Span[] = [], file = "a.md"): LintedFile => ({
  file,
  found,
  comments: [comment],
});

/** @hime5 vpa-textlint.test.unused-directives.cases */
const CASES: Readonly<Record<string, Passes>> = {
  "a message that fills the range": [linted(COMMENT, [INSIDE])],
  "a message that starts before the comment": [linted(COMMENT, [{ ...INSIDE, from: 0 }])],
  "a message that ends after the range": [linted(COMMENT, [{ ...INSIDE, from: 2 }])],
  "a message of another rule": [linted(COMMENT, [{ ...INSIDE, rule: "two/b" }])],
  "a comment for every rule": [linted({ ...COMMENT, rule: EVERY_RULE }, [INSIDE])],
  "a comment for every rule that hides nothing": [linted({ ...COMMENT, rule: EVERY_RULE })],
  "a comment that only the second pass needs": [linted(COMMENT), linted(COMMENT, [INSIDE])],
  "a comment that no pass needs": [linted(COMMENT), linted(COMMENT)],
  "the same place in two files": [linted(COMMENT), linted(COMMENT, [INSIDE], "b.md")],
  "the filter under the name of its package": [
    linted({ ...COMMENT, filter: "textlint-filter-rule-comments" }),
  ],
  "what another filter leaves out": [linted({ ...COMMENT, filter: "allowlist" })],
};

/** @hime5 vpa-textlint.test.unused-directives.unused-law */
const UNUSED_LAW = "a comment is reported once, and only when it hides nothing in any pass";

oracleProperty({
  id: "vpa-textlint.unused-directives.unused",
  owns: [
    "src/lint-text/unused-directives.ts#directivesIn",
    "src/lint-text/unused-directives.ts#unusedIn",
    "src/lint-text/unused-directives.ts#hides",
    "src/lint-text/unused-directives.ts#isIgnore",
    "src/lint-text/unused-directives.ts#readsDirectives",
    "src/lint-text/unused-directives.ts#messageOf",
    "src/lint-text/unused-directives.ts#DIRECTIVE_FILTER",
    "src/lint-text/unused-directives.ts#EVERY_RULE",
    "src/lint-text/unused-directives.ts#UNUSED_DIRECTIVE",
  ],
  law: {
    statement:
      "A textlint-disable comment is reported once when no message of its rule, or of any rule when it names none, lies inside its range in any pass over the file. What another filter leaves out is never reported.",
    authority: AUTHORITY,
    limits:
      "At most three passes over two files, each with at most three messages and three comments on one line, and the names under which textlint-filter-rule-comments can be registered.",
  },
  histories: {
    arbitrary: passesArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(CASES),
    constructed: pipe(
      Rec.toEntries(CASES),
      Arr.map(([name, passes]) => ({ name, enters: [name], build: (): Passes => passes })),
    ),
  },
  reached: (given: Passes): readonly string[] =>
    pipe(
      CASES,
      Rec.filter((passes) => Equal.equals(passes, given)),
      Rec.keys,
    ),
  model: expectedReports,
  driver: observing(reportedIn),
  check: (_given, observations, expected) =>
    differs(REPORTED, UNUSED_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "reports a comment that another pass needs",
      law: UNUSED_LAW,
      history: { constructed: "a comment that only the second pass needs" },
      corrupt: (): readonly Observation[] => [
        { checkpoint: REPORTED, value: [textOf("a.md", "1:2", "one/a")] },
      ],
    },
  ],
});

/** @hime5 vpa-textlint.test.unused-directives.place */
interface Place {
  readonly line: number;
  readonly column: number;
  readonly last: string;
}

/** @hime5 vpa-textlint.test.unused-directives.start */
const START: Place = { line: 1, column: 1, last: "" };

const walked = ({ line, column, last }: Place, unit: string): Place => {
  if (last === "\r" && unit === "\n") {
    return { line, column, last: unit };
  }
  if (unit === "\r" || unit === "\n") {
    return { line: line + ONE, column: ONE, last: unit };
  }
  return { line, column: column + ONE, last: unit };
};

const expectedPlace = (before: readonly string[]): readonly string[] => {
  const { line, column } = pipe(
    before,
    Arr.flatMap(Str.split("")),
    Arr.scan(START, walked),
    Arr.lastNonEmpty,
  );
  return [textOf("a.md", `${String(line)}:${String(column)}`, "one/a")];
};

const placeIn = (before: readonly string[]): readonly string[] => {
  const text = Arr.join(before, "");
  return pipe(
    directivesIn({
      file: "a.md",
      text: `${text}<!-- textlint-disable one/a -->\n`,
      messages: [ignoreAt({ ...COMMENT, from: text.length })],
    }),
    Arr.of,
    unusedIn,
    reportsOf,
  );
};

/** @hime5 vpa-textlint.test.unused-directives.places */
const PLACES: Readonly<Record<string, readonly string[]>> = {
  "at the start of the file": [],
  "after a line feed": ["words", "\n"],
  "after a carriage return": ["words", "\r"],
  "after both": ["words", "\r\n"],
  "after an empty line": ["\n", "\n"],
  "after a character of two units": ["\n", "😀"],
};

/** @hime5 vpa-textlint.test.unused-directives.place-law */
const PLACE_LAW = "a report points at its comment";

oracleProperty({
  id: "vpa-textlint.unused-directives.place",
  owns: [
    "src/lint-text/unused-directives.ts#directiveOf",
    "src/lint-text/unused-directives.ts#LINE_END",
    "src/lint-text/unused-directives.ts#FIRST_COLUMN",
    "src/lint-text/unused-directives.ts#TEXT_START",
  ],
  law: {
    statement:
      "A report carries the line and the column of its comment. A line ends with LF, CR or CRLF, and a column counts UTF-16 units from 1.",
    authority: AUTHORITY,
    limits: "At most six pieces of text before the comment.",
  },
  histories: {
    arbitrary: array(constantFrom("words", "\n", "\r", "\r\n", "😀"), { maxLength: 6 }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(PLACES),
    constructed: pipe(
      Rec.toEntries(PLACES),
      Arr.map(([name, before]) => ({
        name,
        enters: [name],
        build: (): readonly string[] => before,
      })),
    ),
  },
  reached: (given: readonly string[]): readonly string[] =>
    pipe(
      PLACES,
      Rec.filter((before) => Equal.equals(before, given)),
      Rec.keys,
    ),
  model: expectedPlace,
  driver: observing(placeIn),
  check: (_given, observations, expected) =>
    differs(REPORTED, PLACE_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "counts a carriage return as a character",
      law: PLACE_LAW,
      history: { constructed: "after a carriage return" },
      corrupt: (): readonly Observation[] => [
        { checkpoint: REPORTED, value: [textOf("a.md", "1:7", "one/a")] },
      ],
    },
  ],
});
