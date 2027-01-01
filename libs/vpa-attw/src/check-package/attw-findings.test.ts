import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Equal,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { array, boolean, constantFrom, nat, record, uniqueArray } from "fast-check";

import type { Settings } from "#/settings.ts";
import type {
  EntrypointInfo,
  EntrypointResolutionProblem,
  FilePairProblem,
  FileTextRangeProblem,
  InternalResolutionErrorProblem,
  ProblemKind,
  ResolutionKind,
} from "#attw-upstream/types.js";

import { findingsOf } from "./attw-findings.ts";
import type { Checked, Place } from "./attw-findings.ts";

type Problem = Checked["analysis"]["problems"][number];

/** @hime5 vpa-attw.test.attw-findings.spot */
interface Spot {
  readonly entry: string;
  readonly file: string;
  readonly names: readonly string[];
  readonly above: readonly string[];
  readonly newline: string;
  readonly lead: string;
  readonly skipped: number;
  readonly padding: number;
}

/** @hime5 vpa-attw.test.attw-findings.told */
interface Told {
  readonly subject: string;
  readonly place: Place;
}

/** @hime5 vpa-attw.test.attw-findings.shown */
interface Shown extends Place {
  readonly rule: string;
  readonly message: string;
}

/** @hime5 vpa-attw.test.attw-findings.named */
interface Named {
  readonly kind: ProblemKind;
  readonly name: string;
}

/** @hime5 vpa-attw.test.attw-findings.showing */
interface Showing {
  readonly entry: string;
  readonly resolution: ResolutionKind;
  readonly index: number;
}

/** @hime5 vpa-attw.test.attw-findings.package */
interface Package {
  readonly problems: readonly Named[];
  readonly showings: readonly Showing[];
  readonly settings: Settings;
  readonly offersNothing: boolean;
  readonly wildcards: readonly string[];
}

/** @hime5 vpa-attw.test.attw-findings.explained */
interface Explained extends Spot {
  readonly kind: ProblemKind;
}

/** @hime5 vpa-attw.test.attw-findings.runs */
const RUNS = 300;

/** @hime5 vpa-attw.test.attw-findings.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-attw.test.attw-findings.authority */
const AUTHORITY = "libs/vpa-attw/skills/check-package-types/SKILL.md, Core Patterns";

/** @hime5 vpa-attw.test.attw-findings.seen */
const SEEN = "seen";

/** @hime5 vpa-attw.test.attw-findings.start */
const START = 0;

/** @hime5 vpa-attw.test.attw-findings.first-of-its-kind */
const FIRST = 1;

/** @hime5 vpa-attw.test.attw-findings.second-of-its-kind */
const SECOND = 2;

/** @hime5 vpa-attw.test.attw-findings.package-name */
const PACKAGE = "@scope/kit";

/** @hime5 vpa-attw.test.attw-findings.manifest */
const MANIFEST: Place = { file: "package.json" };

/** @hime5 vpa-attw.test.attw-findings.imported */
const IMPORTED = "./gone.js";

/** @hime5 vpa-attw.test.attw-findings.written */
const WRITTEN = `"${IMPORTED}"`;

/** @hime5 vpa-attw.test.attw-findings.longest-shown-line */
const LONGEST_SHOWN_LINE = 500;

/** @hime5 vpa-attw.test.attw-findings.counts-by-default */
const COUNTS_BY_DEFAULT: Readonly<Record<ResolutionKind, boolean>> = {
  node10: false,
  "node16-cjs": false,
  "node16-esm": true,
  bundler: true,
};

/** @hime5 vpa-attw.test.attw-findings.resolutions */
const RESOLUTIONS = Rec.keys(COUNTS_BY_DEFAULT);

/** @hime5 vpa-attw.test.attw-findings.wildcards */
const WILDCARDS = ["./icons/*", "./parts/*.js"];

const inPackage = (file: string): string => `/node_modules/${PACKAGE}/${file}`;

const textBefore = ({ above, newline, lead }: Spot): string =>
  pipe(
    above,
    Arr.map((line) => `${line}${newline}`),
    Arr.append(lead),
    Arr.join(""),
  );

const lineOf = ({ lead, padding }: Spot): string =>
  `${lead}${WRITTEN};${pipe("x", Str.repeat(padding))}`;

const textIn = ({ above, newline, ...spot }: Spot): string =>
  pipe([...above, lineOf({ above, newline, ...spot }), "export {};", ""], Arr.join(newline));

const atEntry = ({ entry }: Spot): Pick<EntrypointResolutionProblem, "entrypoint"> => ({
  entrypoint: entry,
});

const inPair = ({ file }: Spot): FilePairProblem => ({
  typesFileName: inPackage(`${file}.d.ts`),
  implementationFileName: inPackage(`${file}.js`),
});

const inText = (spot: Spot): FileTextRangeProblem => {
  const pos = textBefore(spot).length;
  return { fileName: inPackage(`${spot.file}.d.ts`), pos, end: pos + WRITTEN.length };
};

const importIn = (
  spot: Spot,
): FileTextRangeProblem & Pick<InternalResolutionErrorProblem, "moduleSpecifier"> => {
  const { fileName, pos, end } = inText(spot);
  const from = Num.max(pos - spot.skipped, START);
  return { fileName, pos: from, end, moduleSpecifier: IMPORTED };
};

/** @hime5 vpa-attw.test.attw-findings.problem-of */
const PROBLEM_OF: Readonly<Record<ProblemKind, (spot: Spot) => Problem>> = {
  NoResolution: (spot) => ({ kind: "NoResolution", ...atEntry(spot) }),
  UntypedResolution: (spot) => ({ kind: "UntypedResolution", ...atEntry(spot) }),
  CJSResolvesToESM: (spot) => ({ kind: "CJSResolvesToESM", ...atEntry(spot) }),
  FallbackCondition: (spot) => ({ kind: "FallbackCondition", ...atEntry(spot) }),
  FalseESM: (spot) => ({ kind: "FalseESM", ...inPair(spot) }),
  FalseCJS: (spot) => ({ kind: "FalseCJS", ...inPair(spot) }),
  NamedExports: (spot) => ({ kind: "NamedExports", ...inPair(spot), missing: [...spot.names] }),
  FalseExportDefault: (spot) => ({ kind: "FalseExportDefault", ...inPair(spot) }),
  MissingExportEquals: (spot) => ({ kind: "MissingExportEquals", ...inPair(spot) }),
  InternalResolutionError: (spot) => ({ kind: "InternalResolutionError", ...importIn(spot) }),
  UnexpectedModuleSyntax: (spot) => ({ kind: "UnexpectedModuleSyntax", ...inText(spot) }),
  CJSOnlyExportsDefault: (spot) => ({ kind: "CJSOnlyExportsDefault", ...inText(spot) }),
};

/** @hime5 vpa-attw.test.attw-findings.kinds */
const KINDS = Rec.keys(PROBLEM_OF);

/** @hime5 vpa-attw.test.attw-findings.explanations */
const EXPLANATIONS = pipe(
  PROBLEM_OF,
  Rec.map((_make, kind) => ({
    description: `About ${kind}.`,
    docsUrl: `https://attw.test/${kind}.md`,
  })),
);

const entryTold = ({ entry }: Spot): Told => ({
  subject: `entry point "${entry}"`,
  place: MANIFEST,
});

const pairTold = ({ file }: Spot): Told => ({
  subject: `${file}.d.ts for ${file}.js`,
  place: { file: `${file}.d.ts` },
});

const textTold = (spot: Spot): Told => {
  const file = `${spot.file}.d.ts`;
  const line = spot.above.length + FIRST;
  const column = spot.lead.length + FIRST;
  const subject = `${file}:${String(line)}:${String(column)}`;
  if (lineOf(spot).length > LONGEST_SHOWN_LINE) {
    return { subject, place: { file } };
  }
  return { subject, place: { file, line, column, length: WRITTEN.length } };
};

const after = (start: string, { subject, place }: Told): Told => ({
  subject: `${start} in ${subject}`,
  place,
});

/** @hime5 vpa-attw.test.attw-findings.told-of */
const TOLD_OF: Readonly<Record<ProblemKind, (spot: Spot) => Told>> = {
  NoResolution: entryTold,
  UntypedResolution: entryTold,
  CJSResolvesToESM: entryTold,
  FallbackCondition: entryTold,
  FalseESM: pairTold,
  FalseCJS: pairTold,
  NamedExports: (spot) => after(Arr.join(spot.names, ", "), pairTold(spot)),
  FalseExportDefault: pairTold,
  MissingExportEquals: pairTold,
  InternalResolutionError: (spot) => after(WRITTEN, textTold(spot)),
  UnexpectedModuleSyntax: textTold,
  CJSOnlyExportsDefault: textTold,
};

const shownFor = (kind: ProblemKind, spot: Spot, resolutions: readonly ResolutionKind[]): Shown => {
  const { subject, place } = TOLD_OF[kind](spot);
  const where = `${subject} (${Arr.join(resolutions, ", ")})`;
  return {
    ...place,
    rule: `attw/${kind}`,
    message: `${where}: About ${kind}. https://attw.test/${kind}.md`,
  };
};

const sorted = (shown: readonly Shown[]): readonly Shown[] =>
  pipe(
    shown,
    Arr.sortWith(({ message }) => message, Order.String),
  );

const observing =
  <Given>(read: (given: Given) => unknown) =>
  (given: Given, observe: (checkpoint: string, value: unknown) => void): Promise<void> =>
    Effect.sync(() => read(given)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(SEEN, value);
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

const namesOf =
  <Given>(cases: Readonly<Record<string, Given>>) =>
  (given: Given): readonly string[] =>
    pipe(
      cases,
      Rec.filter((one) => Equal.equals(one, given)),
      Rec.keys,
    );

const constructed = <Given>(
  cases: Readonly<Record<string, Given>>,
): readonly { readonly name: string; readonly enters: string[]; readonly build: () => Given }[] =>
  pipe(
    Rec.toEntries(cases),
    Arr.map(([name, given]) => ({ name, enters: [name], build: (): Given => given })),
  );

const entryOf = (entry: string, showings: readonly Showing[]): EntrypointInfo => {
  const at = (resolutionKind: ResolutionKind): EntrypointInfo["resolutions"][ResolutionKind] => {
    const visibleProblems = pipe(
      showings,
      Arr.filter((showing) =>
        Equal.equals([showing.entry, showing.resolution], [entry, resolutionKind]),
      ),
      Arr.map(({ index }) => index),
    );
    return pipe(
      Option.liftPredicate({ visibleProblems }, () => Arr.isArrayNonEmpty(visibleProblems)),
      Option.match({
        onNone: () => ({ name: entry, resolutionKind }),
        onSome: (visible) => ({ name: entry, resolutionKind, ...visible }),
      }),
    );
  };
  return {
    subpath: entry,
    hasTypes: true,
    isWildcard: false,
    resolutions: {
      node10: at("node10"),
      "node16-cjs": at("node16-cjs"),
      "node16-esm": at("node16-esm"),
      bundler: at("bundler"),
    },
  };
};

const shownBy = (
  {
    problems,
    showings,
    settings,
    ...entryPoints
  }: Omit<Package, "problems"> & {
    readonly problems: readonly Problem[];
  },
  textOf: (file: string) => string,
): readonly Shown[] =>
  pipe(
    findingsOf(
      {
        analysis: {
          packageName: PACKAGE,
          entrypoints: { ".": entryOf(".", showings), "./other": entryOf("./other", showings) },
          problems,
        },
        entryPoints: { ...entryPoints, withoutCode: [] },
        explanations: EXPLANATIONS,
        textOf,
      },
      settings,
    ),
    Arr.map(({ rule, message, place }) => ({
      ...Option.getOrElse(place, () => MANIFEST),
      rule,
      message,
    })),
    sorted,
  );

const spotOf = (name: string): Spot => ({
  entry: `./${name}`,
  file: `dist/${name}`,
  names: [name],
  above: [],
  newline: "\n",
  lead: "",
  skipped: 0,
  padding: 0,
});

const reportOf = ({ problems, ...given }: Package): readonly Shown[] =>
  shownBy(
    {
      ...given,
      problems: pipe(
        problems,
        Arr.map(({ kind, name }) => PROBLEM_OF[kind](spotOf(name))),
      ),
    },
    () => textIn(spotOf("")),
  );

const countsFor =
  ({ ignoreResolutions }: Settings) =>
  (resolution: ResolutionKind): boolean =>
    Option.fromUndefinedOr(ignoreResolutions).pipe(
      Option.match({
        onNone: () => COUNTS_BY_DEFAULT[resolution],
        onSome: (ignored) => !Arr.contains(ignored, resolution),
      }),
    );

const expectedReport = (given: Package): readonly Shown[] => {
  const { problems, showings, settings, offersNothing, wildcards } = given;
  const ignoredKinds = Option.fromUndefinedOr(settings.ignoreProblems).pipe(
    Option.getOrElse((): readonly string[] => []),
  );
  const isShownIn = (problem: Named, resolution: ResolutionKind): boolean =>
    pipe(
      showings,
      Arr.filter((showing) => showing.resolution === resolution),
      Arr.some(({ index }) => Equal.equals(Arr.get(problems, index), Option.some(problem))),
    );
  const resolutionsOf = (problem: Named): readonly ResolutionKind[] =>
    pipe(
      RESOLUTIONS,
      Arr.filter(countsFor(settings)),
      Arr.filter((resolution) => isShownIn(problem, resolution)),
    );
  const isExpected = ({ kind }: Named): boolean =>
    !Arr.contains(ignoredKinds, kind) && (kind !== "NoResolution" || !offersNothing);
  const reported = pipe(
    Arr.dedupe(problems),
    Arr.filter(isExpected),
    Arr.filter((problem) => Arr.isReadonlyArrayNonEmpty(resolutionsOf(problem))),
    Arr.map((problem) => shownFor(problem.kind, spotOf(problem.name), resolutionsOf(problem))),
  );
  return sorted([
    ...reported,
    ...pipe(
      wildcards,
      Arr.map((subpath) => ({
        file: "package.json",
        rule: "attw/wildcard-entry",
        message: `${subpath} stands for several entry points, so their types were not checked. List them one by one in exports.`,
      })),
    ),
  ]);
};

/** @hime5 vpa-attw.test.attw-findings.kind-arb */
const kindArb = constantFrom(...KINDS);

/** @hime5 vpa-attw.test.attw-findings.resolution-arb */
const resolutionArb = constantFrom(...RESOLUTIONS);

/** @hime5 vpa-attw.test.attw-findings.wildcard-arb */
const wildcardArb = constantFrom(...WILDCARDS);

/** @hime5 vpa-attw.test.attw-findings.named-arb */
const namedArb = record({ kind: kindArb, name: constantFrom("one", "two") });

/** @hime5 vpa-attw.test.attw-findings.showing-arb */
const showingArb = record({
  entry: constantFrom(".", "./other"),
  resolution: resolutionArb,
  index: nat({ max: 2 }),
});

/** @hime5 vpa-attw.test.attw-findings.settings-arb */
const settingsArb = record(
  {
    ignoreResolutions: uniqueArray(resolutionArb),
    ignoreProblems: uniqueArray(kindArb, { maxLength: 4 }),
  },
  { requiredKeys: [] },
);

/** @hime5 vpa-attw.test.attw-findings.plain */
const PLAIN: Package = {
  problems: [{ kind: "UntypedResolution", name: "one" }],
  showings: [{ entry: ".", resolution: "bundler", index: START }],
  settings: {},
  offersNothing: false,
  wildcards: [],
};

/** @hime5 vpa-attw.test.attw-findings.package-cases */
const PACKAGE_CASES: Readonly<Record<string, Package>> = {
  "a problem that only an ignored resolution shows": {
    ...PLAIN,
    showings: [
      { entry: ".", resolution: "node10", index: START },
      { entry: "./other", resolution: "node16-cjs", index: START },
    ],
  },
  "a problem that another resolution shows too": {
    ...PLAIN,
    showings: [
      { entry: ".", resolution: "node10", index: START },
      { entry: "./other", resolution: "node16-esm", index: START },
    ],
  },
  "a problem that no resolution shows": { ...PLAIN, showings: [] },
  "a problem of an ignored kind": {
    ...PLAIN,
    settings: { ignoreProblems: ["UntypedResolution"] },
  },
  "a resolution that the settings ignore": {
    ...PLAIN,
    settings: { ignoreResolutions: ["bundler"] },
  },
  "no ignored resolution": {
    ...PLAIN,
    showings: [{ entry: ".", resolution: "node10", index: START }],
    settings: { ignoreResolutions: [] },
  },
  "one of two problems is shown": {
    ...PLAIN,
    problems: [
      { kind: "FalseCJS", name: "one" },
      { kind: "FalseESM", name: "two" },
    ],
    showings: [{ entry: ".", resolution: "bundler", index: FIRST }],
  },
  "one problem that attw found once for each resolution": {
    ...PLAIN,
    problems: [
      { kind: "InternalResolutionError", name: "one" },
      { kind: "InternalResolutionError", name: "two" },
      { kind: "InternalResolutionError", name: "one" },
    ],
    showings: [
      { entry: ".", resolution: "bundler", index: START },
      { entry: ".", resolution: "bundler", index: FIRST },
      { entry: ".", resolution: "node16-esm", index: SECOND },
    ],
  },
  "two kinds of problems of one entry point": {
    ...PLAIN,
    problems: [
      { kind: "UntypedResolution", name: "one" },
      { kind: "FallbackCondition", name: "one" },
    ],
    showings: [
      { entry: ".", resolution: "bundler", index: START },
      { entry: ".", resolution: "bundler", index: FIRST },
    ],
  },
  "a missing entry point of a package that offers nothing": {
    ...PLAIN,
    problems: [{ kind: "NoResolution", name: "one" }],
    offersNothing: true,
  },
  "a missing entry point of a library": {
    ...PLAIN,
    problems: [{ kind: "NoResolution", name: "one" }],
  },
  "another problem of a package that offers nothing": { ...PLAIN, offersNothing: true },
  "two wildcards": { ...PLAIN, wildcards: WILDCARDS },
};

/** @hime5 vpa-attw.test.attw-findings.report-law */
const REPORT_LAW = "a problem is reported once, with the resolutions that count and show it";

oracleProperty({
  id: "vpa-attw.attw-findings.report",
  owns: [
    "src/check-package/attw-findings.ts#findingsOf",
    "src/check-package/attw-findings.ts#shownIn",
    "src/settings.ts#DEFAULT_IGNORED_RESOLUTIONS",
    "src/settings.ts#RESOLUTIONS",
  ],
  law: {
    statement:
      "A problem of a package is one finding, which lists the resolutions that show it and are not ignored. It is none when no such resolution shows it, when its kind is ignored or when it is the missing entry point of a package that offers nothing to import. Every entry point with a wildcard that stands for code is a finding too.",
    authority: AUTHORITY,
    limits: "At most three problems of any kind, two entry points and two wildcards.",
  },
  histories: {
    arbitrary: record({
      problems: array(namedArb, { maxLength: 3 }),
      showings: array(showingArb, { maxLength: 5 }),
      settings: settingsArb,
      offersNothing: boolean(),
      wildcards: uniqueArray(wildcardArb),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(PACKAGE_CASES),
    constructed: constructed(PACKAGE_CASES),
  },
  reached: namesOf(PACKAGE_CASES),
  model: expectedReport,
  driver: observing(reportOf),
  check: (_given, observations, expected) =>
    differs(SEEN, REPORT_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "is silent about a problem that another resolution shows too",
      law: REPORT_LAW,
      history: { constructed: "a problem that another resolution shows too" },
      corrupt: (): readonly Observation[] => [{ checkpoint: SEEN, value: [] }],
    },
  ],
});

const explainedOf = ({ kind, ...spot }: Explained): readonly Shown[] => {
  const files: Readonly<Record<string, string>> = { [`${spot.file}.d.ts`]: textIn(spot) };
  return shownBy({ ...PLAIN, problems: [PROBLEM_OF[kind](spot)] }, (file) =>
    pipe(
      Rec.get(files, file),
      Option.getOrElse(() => "another file"),
    ),
  );
};

const expectedExplained = ({ kind, ...spot }: Explained): readonly Shown[] => [
  shownFor(kind, spot, ["bundler"]),
];

/** @hime5 vpa-attw.test.attw-findings.below */
const BELOW: Explained = {
  kind: "InternalResolutionError",
  entry: "./other",
  file: "dist/one",
  names: ["join", "split"],
  above: ["// 日本語 𝒳 😀", "\texport {};"],
  newline: "\n",
  lead: "/* 日本 😀 */ import  ",
  skipped: 1,
  padding: 0,
};

/** @hime5 vpa-attw.test.attw-findings.longest-padding */
const LONGEST_PADDING = LONGEST_SHOWN_LINE - lineOf(BELOW).length;

/** @hime5 vpa-attw.test.attw-findings.longest-line */
const LONGEST_LINE: Explained = { ...BELOW, newline: "\r\n", padding: LONGEST_PADDING };

/** @hime5 vpa-attw.test.attw-findings.explained-cases */
const EXPLAINED_CASES: Readonly<Record<string, Explained>> = {
  ...pipe(
    KINDS,
    Rec.fromIterableWith((kind): readonly [string, Explained] => [kind, { ...BELOW, kind }]),
  ),
  "an import on the first line": { ...BELOW, above: [] },
  "an import at the start of a line": { ...BELOW, lead: "" },
  "an import whose range begins two lines above": { ...BELOW, lead: "", skipped: 12 },
  "an import after other line ends": { ...BELOW, newline: "\r\n" },
  "an import in the longest line that is shown": LONGEST_LINE,
  "an import in a longer line": { ...BELOW, padding: LONGEST_PADDING + FIRST },
};

/** @hime5 vpa-attw.test.attw-findings.name-arb */
const nameArb = constantFrom("join", "split", "map");

/** @hime5 vpa-attw.test.attw-findings.line-arb */
const lineArb = constantFrom(
  "",
  "// 日本語 𝒳 😀",
  "/* one\u2028line */ export {};",
  "\texport {};",
);

/** @hime5 vpa-attw.test.attw-findings.explained-law */
const EXPLAINED_LAW = "a finding tells where the problem is and what is wrong";

oracleProperty({
  id: "vpa-attw.attw-findings.explained",
  owns: [
    "src/check-package/attw-findings.ts#findingOf",
    "src/check-package/attw-findings.ts#subjectIn",
    "src/check-package/attw-findings.ts#entryIn",
    "src/check-package/attw-findings.ts#rangeAt",
    "src/check-package/attw-findings.ts#inside",
  ],
  law: {
    statement:
      "The message of a problem names its entry point, its two files or its file with the line and the column, and before these the exports that are missing or the import that does not resolve. The sentence and the page with which attw explains the kind follow. The finding points at the file and place that the message names, at the file alone when the line is longer than 500 characters, or at no file when the problem has none.",
    authority: AUTHORITY,
    limits:
      "One problem of each kind, in a file with at most three lines above it and two kinds of line ends.",
  },
  histories: {
    arbitrary: record({
      kind: kindArb,
      entry: constantFrom(".", "./other"),
      file: constantFrom("one", "dist/one", "node_modules/bundled/one"),
      names: uniqueArray(nameArb, { minLength: 1 }),
      above: array(lineArb, { maxLength: 3 }),
      newline: constantFrom("\n", "\r\n"),
      lead: constantFrom("", "export * from ", "/* 日本 😀 */ import  "),
      skipped: nat({ max: 30 }),
      padding: nat({ max: 600 }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(EXPLAINED_CASES),
    constructed: constructed(EXPLAINED_CASES),
  },
  reached: namesOf(EXPLAINED_CASES),
  model: expectedExplained,
  driver: observing(explainedOf),
  check: (_given, observations, expected) =>
    differs(SEEN, EXPLAINED_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "repeats the name of the rule",
      law: EXPLAINED_LAW,
      history: { constructed: "FalseCJS" },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: SEEN,
          value: [{ ...MANIFEST, rule: "attw/FalseCJS", message: "FalseCJS" }],
        },
      ],
    },
  ],
});
