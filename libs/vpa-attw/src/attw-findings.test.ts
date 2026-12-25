import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Equal, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record, uniqueArray } from "fast-check";

import type {
  EntrypointInfo,
  EntrypointResolutionProblem,
  FilePairProblem,
  FileTextRangeProblem,
  InternalResolutionErrorProblem,
  NamedExportsProblem,
  Problem,
  ResolutionKind,
} from "#attw-upstream/types.js";

import { findingsOf } from "./attw-findings.ts";
import type { Settings } from "./settings.ts";

type Kind = Problem["kind"];

/** @hime5 vpa-attw.test.attw-findings.place */
interface Place {
  readonly entry: string;
  readonly resolution: ResolutionKind;
  readonly file: string;
  readonly names: readonly string[];
}

/** @hime5 vpa-attw.test.attw-findings.showing */
interface Showing {
  readonly entry: string;
  readonly resolution: ResolutionKind;
  readonly problem: string;
}

/** @hime5 vpa-attw.test.attw-findings.package */
interface Package {
  readonly kinds: readonly Kind[];
  readonly showings: readonly Showing[];
  readonly settings: Settings;
  readonly offersNothing: boolean;
  readonly wildcards: readonly string[];
}

/** @hime5 vpa-attw.test.attw-findings.named */
interface Named extends Omit<Place, "file"> {
  readonly kind: Kind;
  readonly owner: string;
}

/** @hime5 vpa-attw.test.attw-findings.runs */
const RUNS = 300;

/** @hime5 vpa-attw.test.attw-findings.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-attw.test.attw-findings.authority */
const AUTHORITY = "libs/vpa-attw/skills/check-package-types/SKILL.md, What is checked";

/** @hime5 vpa-attw.test.attw-findings.seen */
const SEEN = "seen";

/** @hime5 vpa-attw.test.attw-findings.package-name */
const PACKAGE = "@scope/kit";

/** @hime5 vpa-attw.test.attw-findings.counts-by-default */
const COUNTS_BY_DEFAULT: Readonly<Record<ResolutionKind, boolean>> = {
  node10: false,
  "node16-cjs": false,
  "node16-esm": true,
  bundler: true,
};

/** @hime5 vpa-attw.test.attw-findings.resolutions */
const RESOLUTIONS = Rec.keys(COUNTS_BY_DEFAULT);

/** @hime5 vpa-attw.test.attw-findings.problems */
const PROBLEMS = ["first", "second", "third"];

/** @hime5 vpa-attw.test.attw-findings.wildcards */
const WILDCARDS = ["./icons/*", "./parts/*.js"];

const atEntry = ({ entry, resolution }: Place): EntrypointResolutionProblem => ({
  entrypoint: entry,
  resolutionKind: resolution,
});

const inPair = ({ file }: Place): FilePairProblem => ({
  typesFileName: `${file}.d.ts`,
  implementationFileName: `${file}.js`,
});

const missingIn = (
  place: Place,
): FilePairProblem & Pick<NamedExportsProblem, "isMissingAllNamed" | "missing"> => ({
  ...inPair(place),
  isMissingAllNamed: false,
  missing: [...place.names],
});

const inText = ({ file }: Place): FileTextRangeProblem => ({
  fileName: `${file}.d.ts`,
  pos: 0,
  end: 1,
});

const importIn = (
  place: Place,
): FileTextRangeProblem &
  Pick<InternalResolutionErrorProblem, "moduleSpecifier" | "resolutionOption" | "trace"> => ({
  ...inText(place),
  resolutionOption: "node16",
  moduleSpecifier: "./gone.js",
  trace: ["not a detail"],
});

/** @hime5 vpa-attw.test.attw-findings.details-in */
const FIELDS_OF: Readonly<Record<Kind, (place: Place) => object>> = {
  NoResolution: atEntry,
  UntypedResolution: atEntry,
  CJSResolvesToESM: atEntry,
  FallbackCondition: atEntry,
  FalseESM: inPair,
  FalseCJS: inPair,
  NamedExports: missingIn,
  FalseExportDefault: inPair,
  MissingExportEquals: inPair,
  InternalResolutionError: importIn,
  UnexpectedModuleSyntax: inText,
  CJSOnlyExportsDefault: inText,
};

/** @hime5 vpa-attw.test.attw-findings.kinds */
const KINDS = Rec.keys(FIELDS_OF);

const problemOf = (kind: Kind, place: Place): { readonly kind: Kind } => ({
  ...FIELDS_OF[kind](place),
  kind,
});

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
      Arr.map(({ problem }) => PROBLEMS.indexOf(problem)),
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

const reportOf = ({ kinds, showings, settings, ...entryPoints }: Package): readonly string[] =>
  pipe(
    findingsOf(
      {
        analysis: {
          packageName: PACKAGE,
          entrypoints: { ".": entryOf(".", showings), "./other": entryOf("./other", showings) },
          problems: Arr.zipWith(kinds, PROBLEMS, (kind, name) =>
            problemOf(kind, { entry: name, resolution: "bundler", file: name, names: [] }),
          ),
        },
        entryPoints: { ...entryPoints, withoutCode: [] },
      },
      settings,
    ),
    Arr.flatMap(({ rule, message }) =>
      pipe(
        [...PROBLEMS, ...WILDCARDS],
        Arr.filter((name) => Str.includes(name)(message)),
        Arr.map((name) => `${rule} ${name}`),
      ),
    ),
  );

const expectedReport = (given: Package): readonly string[] => {
  const { kinds, showings, settings, offersNothing, wildcards } = given;
  const ignoredKinds = Option.fromUndefinedOr(settings.ignoreProblems).pipe(
    Option.getOrElse((): readonly string[] => []),
  );
  const counts = (resolution: ResolutionKind): boolean =>
    Option.fromUndefinedOr(settings.ignoreResolutions).pipe(
      Option.match({
        onNone: () => COUNTS_BY_DEFAULT[resolution],
        onSome: (ignored) => !Arr.contains(ignored, resolution),
      }),
    );
  const isShown = (problem: string): boolean =>
    pipe(
      showings,
      Arr.some((showing) => showing.problem === problem && counts(showing.resolution)),
    );
  const isExpected = (kind: Kind): boolean =>
    !Arr.contains(ignoredKinds, kind) && (kind !== "NoResolution" || !offersNothing);
  const reported = pipe(
    Arr.zip(kinds, PROBLEMS),
    Arr.filter(([kind, problem]) => isShown(problem) && isExpected(kind)),
    Arr.map(([kind, problem]) => `attw/${kind} ${problem}`),
  );
  return [
    ...reported,
    ...pipe(
      wildcards,
      Arr.map((subpath) => `attw/wildcard-entry ${subpath}`),
    ),
  ];
};

/** @hime5 vpa-attw.test.attw-findings.kind-arb */
const kindArb = constantFrom(...KINDS);

/** @hime5 vpa-attw.test.attw-findings.resolution-arb */
const resolutionArb = constantFrom(...RESOLUTIONS);

/** @hime5 vpa-attw.test.attw-findings.wildcard-arb */
const wildcardArb = constantFrom(...WILDCARDS);

/** @hime5 vpa-attw.test.attw-findings.showing-arb */
const showingArb = record({
  entry: constantFrom(".", "./other"),
  resolution: resolutionArb,
  problem: constantFrom(...PROBLEMS),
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
  kinds: ["UntypedResolution"],
  showings: [{ entry: ".", resolution: "bundler", problem: "first" }],
  settings: {},
  offersNothing: false,
  wildcards: [],
};

/** @hime5 vpa-attw.test.attw-findings.package-cases */
const PACKAGE_CASES: Readonly<Record<string, Package>> = {
  "a problem that only an ignored resolution shows": {
    ...PLAIN,
    showings: [
      { entry: ".", resolution: "node10", problem: "first" },
      { entry: "./other", resolution: "node16-cjs", problem: "first" },
    ],
  },
  "a problem that another resolution shows too": {
    ...PLAIN,
    showings: [
      { entry: ".", resolution: "node10", problem: "first" },
      { entry: "./other", resolution: "node16-esm", problem: "first" },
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
    showings: [{ entry: ".", resolution: "node10", problem: "first" }],
    settings: { ignoreResolutions: [] },
  },
  "one of two problems is shown": {
    ...PLAIN,
    kinds: ["FalseCJS", "FalseESM"],
    showings: [{ entry: ".", resolution: "bundler", problem: "second" }],
  },
  "a missing entry point of a package that offers nothing": {
    ...PLAIN,
    kinds: ["NoResolution"],
    offersNothing: true,
  },
  "a missing entry point of a library": { ...PLAIN, kinds: ["NoResolution"] },
  "another problem of a package that offers nothing": { ...PLAIN, offersNothing: true },
  "two wildcards": { ...PLAIN, wildcards: WILDCARDS },
};

/** @hime5 vpa-attw.test.attw-findings.report-law */
const REPORT_LAW = "a problem is reported when a resolution that counts shows it";

oracleProperty({
  id: "vpa-attw.attw-findings.report",
  owns: [
    "src/attw-findings.ts#findingsOf",
    "src/attw-findings.ts#shownIn",
    "src/settings.ts#DEFAULT_IGNORED_RESOLUTIONS",
  ],
  law: {
    statement:
      "A problem of a package is a finding when a resolution that is not ignored shows it, its kind is not ignored and it is not the missing entry point of a package that offers nothing to import, and every entry point with a wildcard that stands for code is a finding.",
    authority: AUTHORITY,
    limits: "At most three problems of any kind, two entry points and two wildcards.",
  },
  histories: {
    arbitrary: record({
      kinds: array(kindArb, { maxLength: 3 }),
      showings: array(showingArb, { maxLength: 4 }),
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

/** @hime5 vpa-attw.test.attw-findings.name-arb */
const nameArb = constantFrom("join", "split", "map");

const messagesOf = ({ kind, owner, ...place }: Named): readonly string[] =>
  pipe(
    findingsOf(
      {
        analysis: {
          packageName: PACKAGE,
          entrypoints: {
            ".": entryOf(".", [{ entry: ".", resolution: "bundler", problem: "first" }]),
          },
          problems: [problemOf(kind, { ...place, file: `/node_modules/${owner}/dist/one` })],
        },
        entryPoints: { withoutCode: [], wildcards: [], offersNothing: false },
      },
      {},
    ),
    Arr.map(({ message }) => message),
  );

const fileIn = (owner: string): string => {
  const inside = Option.liftPredicate("dist/one", () => owner === PACKAGE);
  return pipe(
    inside,
    Option.getOrElse(() => `/node_modules/${owner}/dist/one`),
  );
};

const entryDetails = ({ entry, resolution }: Named): readonly string[] => [entry, resolution];

const pairDetails = ({ owner }: Named): readonly string[] => [
  `${fileIn(owner)}.d.ts`,
  `${fileIn(owner)}.js`,
];

const textDetails = ({ owner }: Named): readonly string[] => [`${fileIn(owner)}.d.ts`];

/** @hime5 vpa-attw.test.attw-findings.details-of */
const DETAILS_OF: Readonly<Record<Kind, (named: Named) => readonly string[]>> = {
  NoResolution: entryDetails,
  UntypedResolution: entryDetails,
  CJSResolvesToESM: entryDetails,
  FallbackCondition: entryDetails,
  FalseESM: pairDetails,
  FalseCJS: pairDetails,
  NamedExports: (named) => [...pairDetails(named), ...named.names],
  FalseExportDefault: pairDetails,
  MissingExportEquals: pairDetails,
  InternalResolutionError: (named) => [...textDetails(named), "./gone.js", "node16"],
  UnexpectedModuleSyntax: textDetails,
  CJSOnlyExportsDefault: textDetails,
};

const expectedMessages = (named: Named): readonly string[] => [
  `${named.kind} (${Arr.join(DETAILS_OF[named.kind](named), " ")})`,
];

/** @hime5 vpa-attw.test.attw-findings.named-cases */
const NAMED_CASES: Readonly<Record<string, Named>> = pipe(
  KINDS,
  Rec.fromIterableWith((kind): readonly [Kind, Named] => [
    kind,
    {
      kind,
      entry: "./other",
      resolution: "node16-esm",
      owner: PACKAGE,
      names: ["join", "split"],
    },
  ]),
);

/** @hime5 vpa-attw.test.attw-findings.message-law */
const MESSAGE_LAW = "the message names where the problem is";

oracleProperty({
  id: "vpa-attw.attw-findings.message",
  owns: [
    "src/attw-findings.ts#messageOf",
    "src/attw-findings.ts#detailsOf",
    "src/attw-findings.ts#DETAILS",
  ],
  law: {
    statement:
      "The message of a problem names its entry point and resolution or its files, a file of the package as its manifest names it, and also the names that are missing or the import that does not resolve.",
    authority: AUTHORITY,
    limits:
      "One problem of each kind, in the package, in a package beside it or in one whose name continues its name.",
  },
  histories: {
    arbitrary: record({
      kind: kindArb,
      entry: constantFrom(".", "./other"),
      resolution: resolutionArb,
      owner: constantFrom(PACKAGE, "@scope/kit-two", "kit"),
      names: uniqueArray(nameArb),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(NAMED_CASES),
    constructed: constructed(NAMED_CASES),
  },
  reached: namesOf(NAMED_CASES),
  model: expectedMessages,
  driver: observing(messagesOf),
  check: (_given, observations, expected) =>
    differs(SEEN, MESSAGE_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "names the kind alone",
      law: MESSAGE_LAW,
      history: { constructed: "FalseCJS" },
      corrupt: (): readonly Observation[] => [{ checkpoint: SEEN, value: ["FalseCJS ()"] }],
    },
  ],
});
