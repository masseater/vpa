import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Equal,
  Formatter,
  Option,
  Order as Ord,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  identity,
  pipe,
} from "effect";
import { constantFrom, record } from "fast-check";

import { definePreset } from "#/define-preset.ts";

import { composeFrom } from "./compose.ts";
import { WAYS } from "./ways.test.fixture.ts";
import type { Way } from "./ways.test.fixture.ts";

const leavesIn = (path: string, value: unknown): readonly string[] => {
  if (Arr.isArray(value)) {
    return pipe(
      value,
      Arr.flatMap((item) => leavesIn(path, item)),
    );
  }
  if (Predicate.isObject(value)) {
    return pipe(
      Rec.toEntries({ ...value }),
      Arr.flatMap(([name, inner]) => leavesIn(`${path} ${name}`, inner)),
    );
  }
  return [`${path} = ${Formatter.format(value)}`];
};

/** @hime5 vpa-presets.test.decide.writing */
interface Writing extends Readonly<Record<Way, string>> {
  readonly target: string;
}

/** @hime5 vpa-presets.test.decide.plan */
interface Plan {
  readonly root: Writing;
  readonly workspace: Writing;
}

/** @hime5 vpa-presets.test.decide.attempt */
interface Attempt {
  readonly asker: string;
  readonly path: string;
  readonly part: object;
}

/** @hime5 vpa-presets.test.decide.lines */
const Lines = Schema.Array(Schema.String);

/** @hime5 vpa-presets.test.decide.rules */
const Rules = Schema.Record(Schema.String, Schema.Unknown);

/** @hime5 vpa-presets.test.decide.lint */
const Lint = Schema.Struct({
  rules: Rules,
  overrides: Schema.Struct({ files: Lines, rules: Rules }).pipe(Schema.Array, Schema.optionalKey),
});

/** @hime5 vpa-presets.test.decide.settings */
const Settings = Schema.Struct({ lint: Lint });

/** @hime5 vpa-presets.test.decide.seen */
const Seen = Schema.Struct({
  refused: Lines,
  isSettled: Schema.Boolean,
  switchedOff: Lines,
  changed: Lines,
});

/** @hime5 vpa-presets.test.decide.runs */
const RUNS = 200;

/** @hime5 vpa-presets.test.decide.one */
const ONE = 1;

/** @hime5 vpa-presets.test.decide.off-level */
const OFF_LEVEL = 0;

/** @hime5 vpa-presets.test.decide.warning-level */
const WARNING_LEVEL = 1;

/** @hime5 vpa-presets.test.decide.error-level */
const ERROR_LEVEL = 2;

/** @hime5 vpa-presets.test.decide.silent-share */
const SILENT_SHARE = 60;

/** @hime5 vpa-presets.test.decide.checkpoint */
const COMPOSED = "composed";

/** @hime5 vpa-presets.test.decide.catalog-name */
const BASE = "base";

/** @hime5 vpa-presets.test.decide.distributed */
const HOUSE = "local/house";

/** @hime5 vpa-presets.test.decide.nothing */
const NOTHING = "nothing";

/** @hime5 vpa-presets.test.decide.targets */
const TARGETS = [BASE, HOUSE, NOTHING, "*"];

/** @hime5 vpa-presets.test.decide.config */
const CONFIG = "vite.config.ts";

/** @hime5 vpa-presets.test.decide.directory */
const DIRECTORY = "libs/a";

/** @hime5 vpa-presets.test.decide.tests */
const TESTS = "**/*.test.ts";

/** @hime5 vpa-presets.test.decide.anything */
const ANYTHING = "**";

/** @hime5 vpa-presets.test.decide.source */
const SOURCE = ["src/**"];

/** @hime5 vpa-presets.test.decide.generated */
const GENERATED = ["generated/**"];

/** @hime5 vpa-presets.test.decide.switched */
const SWITCHED = "eslint/no-var";

/** @hime5 vpa-presets.test.decide.tuned */
const TUNED = "eslint/max-lines";

/** @hime5 vpa-presets.test.decide.categorized */
const CATEGORIZED = "eslint/no-alert";

/** @hime5 vpa-presets.test.decide.checked-paths */
const PATHS = ["src/a.ts", "src/a.test.ts", "libs/a/src/a.ts", "libs/a/src/a.test.ts"];

/** @hime5 vpa-presets.test.decide.base-parts */
const BASE_PARTS: object = {
  lint: {
    plugins: ["eslint"],
    categories: Rec.fromIterableWith(
      ["correctness", "suspicious", "pedantic", "perf", "style", "restriction", "nursery"],
      (name) => [name, "error"],
    ),
    rules: { [SWITCHED]: "error", [TUNED]: ["error", { max: 300 }] },
    overrides: [{ files: [TESTS], rules: { [TUNED]: "off" } }],
    ignorePatterns: GENERATED,
  },
  y8: { rules: { "y8/asked": "error" }, ignores: GENERATED },
};

/** @hime5 vpa-presets.test.decide.house-parts */
const HOUSE_PARTS: object = {
  fallow: {
    production: true,
    rules: { "unused-exports": "error" },
    ignorePatterns: GENERATED,
    ignoreDependencies: [],
    duplicates: { mode: "strict" },
    bannedDependencies: ["lodash"],
  },
  commitlint: { rules: { "type-enum": [ERROR_LEVEL, "always", ["feat", "fix"]] } },
  textlint: { rules: { "no-todo": true } },
  gitHooks: { "pre-push": "vp run verify" },
  bannedFiles: { files: ["**/.eslintrc*"] },
};

const linting = (rule: string, value: unknown): Attempt => ({
  asker: BASE,
  path: `lint › rules › ${rule}`,
  part: { lint: { rules: { [rule]: value } } },
});

const inFallow = (path: string, part: object): Attempt => ({
  asker: HOUSE,
  path: `fallow › ${path}`,
  part: { fallow: part },
});

/** @hime5 vpa-presets.test.decide.loosening */
const LOOSENING: Readonly<Record<string, Attempt>> = {
  "a rule": linting(SWITCHED, "off"),
  "a rule as a warning": linting(SWITCHED, ["warn"]),
  "a rule by its number": linting(TUNED, [WARNING_LEVEL, { max: 300 }]),
  "a rule that a category asks for": linting(CATEGORIZED, "allow"),
  "a rule in some files": {
    ...linting(SWITCHED, "off"),
    part: { lint: { overrides: [{ files: SOURCE, rules: { [SWITCHED]: "off" } }] } },
  },
  "a rule in what it extends": {
    ...linting(SWITCHED, OFF_LEVEL),
    part: { lint: { extends: [{ rules: { [SWITCHED]: OFF_LEVEL } }] } },
  },
  "a rule that no preset asks for": {
    asker: NOTHING,
    path: "y8 › rules › y8/default",
    part: { y8: { rules: { "y8/default": "off" } } },
  },
  "a category": {
    asker: BASE,
    path: "lint › categories › style",
    part: { lint: { categories: { style: "warn" } } },
  },
  "files from Oxlint": {
    asker: BASE,
    path: "lint › ignorePatterns",
    part: { lint: { ignorePatterns: SOURCE } },
  },
  "files from a linter": {
    asker: BASE,
    path: "y8 › ignores",
    part: { y8: { ignores: SOURCE } },
  },
  "files from fallow": inFallow("ignorePatterns", { ignorePatterns: SOURCE }),
  "files from the search for copies": inFallow("duplicates › ignore", {
    duplicates: { ignore: SOURCE },
  }),
  "files from the measure of health": inFallow("health › ignore", { health: { ignore: SOURCE } }),
  "exports from fallow": inFallow("ignoreExports", {
    ignoreExports: [{ file: "src/a.ts", exports: ["*"] }],
  }),
  "a kind of finding": inFallow("rules › unused-exports", { rules: { "unused-exports": "warn" } }),
  "another value than a preset": inFallow("production", { production: false }),
  "a rule for commits": {
    asker: HOUSE,
    path: "commitlint › rules › type-enum",
    part: { commitlint: { rules: { "type-enum": [OFF_LEVEL] } } },
  },
  "a rule for texts": {
    asker: HOUSE,
    path: "textlint › rules › no-todo",
    part: { textlint: { rules: { "no-todo": false } } },
  },
  "another hook": {
    asker: HOUSE,
    path: "gitHooks › pre-push",
    part: { gitHooks: { "pre-push": "true" } },
  },
};

/** @hime5 vpa-presets.test.decide.banned-file */
const BANNED_FILE = "a banned file";

/** @hime5 vpa-presets.test.decide.harmless */
const HARMLESS: Readonly<Record<string, Attempt>> = {
  [NOTHING]: { asker: NOTHING, path: "", part: {} },
  [BANNED_FILE]: {
    asker: HOUSE,
    path: "bannedFiles",
    part: { bannedFiles: { files: ["**/.eslintrc.json"] } },
  },
  "other options": linting(TUNED, ["error", { max: 400 }]),
  "options for a rule that a category asks for": linting(CATEGORIZED, ["error", { deep: true }]),
  "a dependency that fallow cannot see": inFallow("ignoreDependencies", {
    ignoreDependencies: ["left-pad"],
  }),
  "a banned dependency": inFallow("bannedDependencies", { bannedDependencies: ["lodash"] }),
  "an entry": inFallow("entry", { entry: ["src/extra.ts"] }),
};

/** @hime5 vpa-presets.test.decide.attempts */
const ATTEMPTS: Readonly<Record<string, Attempt>> = { ...LOOSENING, ...HARMLESS };

/** @hime5 vpa-presets.test.decide.silent */
const SILENT: Writing = { direct: NOTHING, except: NOTHING, local: NOTHING, target: BASE };

/** @hime5 vpa-presets.test.decide.attempt-arb */
const attemptArb = constantFrom(...Arr.replicate(NOTHING, SILENT_SHARE), ...Rec.keys(ATTEMPTS));

/** @hime5 vpa-presets.test.decide.writing-arb */
const writingArb = record({
  direct: attemptArb,
  except: attemptArb,
  local: attemptArb,
  target: constantFrom(...TARGETS),
});

const inRoot = (writing: Partial<Writing>): Plan => ({
  root: { ...SILENT, ...writing },
  workspace: SILENT,
});

/** @hime5 vpa-presets.test.decide.refusals */
const REFUSALS: Readonly<Record<string, Plan>> = {
  ...Rec.fromEntries(
    Arr.cartesianWith(Rec.toEntries(LOOSENING), WAYS, ([name, { asker }], way) => [
      `${name}, ${way}`,
      inRoot({ [way]: name, target: asker }),
    ]),
  ),
  "a banned file, except": inRoot({ except: BANNED_FILE, target: HOUSE }),
  "a rule, in a workspace": { root: SILENT, workspace: { ...SILENT, local: "a rule" } },
};

/** @hime5 vpa-presets.test.decide.settlements */
const SETTLEMENTS: Readonly<Record<string, Plan>> = {
  "nothing written": inRoot({}),
  "other options for a rule": inRoot({ except: "other options" }),
  "options where a category asks": inRoot({
    local: "options for a rule that a category asks for",
  }),
  "a dependency left alone": inRoot({
    except: "a dependency that fallow cannot see",
    target: HOUSE,
  }),
  "a dependency allowed": inRoot({ except: "a banned dependency", target: HOUSE }),
  "an entry added": inRoot({ local: "an entry" }),
};

/** @hime5 vpa-presets.test.decide.scenes */
const SCENES = { ...REFUSALS, ...SETTLEMENTS };

/** @hime5 vpa-presets.test.decide.written */
interface Written {
  readonly attempt: Attempt;
  readonly voice: string;
  readonly isRefused: boolean;
}

const partOf = (name: string): Attempt =>
  ATTEMPTS[name] ?? { asker: NOTHING, path: name, part: {} };

const ownName = (directory: string): string => `local/${Str.length(directory)}`;

const writtenIn = (
  directory: string,
  writing: Writing,
  askedInSomeFiles: readonly string[],
): readonly Written[] => {
  const file = Arr.join([...Arr.liftPredicate(Str.isNonEmpty)(directory), CONFIG], "/");
  const voices: Readonly<Record<Way, string>> = {
    direct: `${file} `,
    except: `${file} の except › ${writing.target}「${NOTHING}」`,
    local: `${ownName(directory)}「${NOTHING}」`,
  };
  return pipe(
    WAYS,
    Arr.map((way) => {
      const name = writing[way];
      const attempt = partOf(name);
      const isLiftedBan = name === BANNED_FILE && way === "except" && writing.target === HOUSE;
      const askers = Arr.filter([attempt.asker], (asker) => asker !== NOTHING);
      const isAsked = Arr.isArrayNonEmpty(askers) || Arr.contains(askedInSomeFiles, name);
      const isNamingAsker = isAsked && Arr.contains([...askers, "*"], writing.target);
      return {
        attempt,
        voice: voices[way],
        isRefused: isLiftedBan || (Rec.has(LOOSENING, name) && (way !== "except" || isNamingAsker)),
      };
    }),
  );
};

const refusedIn = ({ root, workspace }: Plan): readonly string[] => {
  const askedBelow = Arr.difference([workspace.local], [root.local]);
  return pipe(
    [...writtenIn("", root, askedBelow), ...writtenIn(DIRECTORY, workspace, [])],
    Arr.filter(({ isRefused }) => isRefused),
    Arr.map(({ attempt, voice }) => `${attempt.path}: ${voice}`),
    Arr.sortWith(identity, Ord.String),
  );
};

const toldIn = (message: string): readonly string[] =>
  pipe(
    Str.split(message, "\n\n"),
    Arr.filter(Str.includes(" は、リポジトリからは緩められない\n")),
    Arr.map((text) => {
      const [head, subject = ""] = Str.split(text, "\n");
      const [, path = ""] = Str.split(Str.replace(" は、リポジトリ", "\0")(head), /\. |\0/u);
      const [, side = ""] = Str.split(subject, " … ");
      return `${path}: ${Arr.headNonEmpty(Str.split(side, "が"))}`;
    }),
    Arr.sortWith(identity, Ord.String),
  );

const isMatched =
  (path: string) =>
  (glob: string): boolean =>
    (glob === TESTS && Str.endsWith(".test.ts")(path)) ||
    (glob !== TESTS && Str.startsWith(Str.replace(ANYTHING, "")(glob))(path));

const switchedOffIn = ({ rules, overrides = [] }: typeof Lint.Type): readonly string[] =>
  Arr.cartesianWith([SWITCHED, TUNED, CATEGORIZED], PATHS, (rule, path) => {
    const met = pipe(
      overrides,
      Arr.filter(({ files }) => pipe(files, Arr.some(isMatched(path)))),
      Arr.map(({ rules: scoped }) => scoped),
    );
    const last = pipe([rules, ...met], Arr.map(Rec.get(rule)), Arr.getSomes, Arr.last);
    return Arr.liftPredicate(() =>
      Option.exists(last, (value) => !Arr.ensure(value).includes("error")),
    )(`${rule} on ${path}`);
  }).flat();

/** @hime5 vpa-presets.test.decide.open-places */
const OPEN_PLACES = [
  " lint rules",
  " lint overrides",
  " fallow ignoreDependencies",
  " fallow bannedDependencies",
];

const closedIn = (settings: object): readonly string[] =>
  pipe(
    leavesIn("", settings),
    Arr.filter(
      (leaf) =>
        !pipe(
          OPEN_PLACES,
          Arr.some((place) => Str.startsWith(place)(leaf)),
        ),
    ),
  );

const changedBetween = (before: object, after: object): readonly string[] => [
  ...Arr.difference(closedIn(before), closedIn(after)),
  ...pipe(
    Arr.difference(closedIn(after), closedIn(before)),
    Arr.filter((leaf) => Str.includes("ignore")(leaf) || Str.includes("excludeFiles")(leaf)),
  ),
];

type GivenSource = Parameters<ReturnType<typeof composeFrom>>[0][number];

const sourceIn = (directory: string, { direct, except, local, target }: Writing): GivenSource => {
  const named = Arr.liftPredicate(() => except !== NOTHING)(target);
  const exceptions = Rec.fromIterableWith(named, (name) => [
    name,
    { [NOTHING]: partOf(except).part },
  ]);
  return {
    name: Arr.join([...Arr.liftPredicate(Str.isNonEmpty)(directory), CONFIG], "/"),
    directory,
    config: {
      ...partOf(direct).part,
      presets: {
        [ownName(directory)]: definePreset({ reason: NOTHING, parts: partOf(local).part }),
        except: exceptions,
      },
    },
  };
};

/** @hime5 vpa-presets.test.decide.distributor */
const DISTRIBUTOR: GivenSource = {
  name: "distributor",
  isDistributor: true,
  config: {
    presets: {
      [BASE]: true,
      [HOUSE]: definePreset({ reason: "house", parts: HOUSE_PARTS }),
    },
  },
};

const lintOf = (settings: object): typeof Lint.Type =>
  pipe(
    Option.liftPredicate(settings, Schema.is(Settings)),
    Option.match({
      onNone: () => ({ rules: { [SWITCHED]: "nothing came out" } }),
      onSome: ({ lint }) => lint,
    }),
  );

const composedOf = ({ root, workspace }: Plan): Effect.Effect<typeof Seen.Type> =>
  Effect.gen(function* compose() {
    const composeWith = composeFrom({
      [BASE]: definePreset({ reason: "base", parts: BASE_PARTS }),
    });
    const before = yield* Effect.orDie(composeWith([DISTRIBUTOR], Option.none()));
    const sources = [DISTRIBUTOR, sourceIn("", root), sourceIn(DIRECTORY, workspace)];
    return yield* composeWith(sources, Option.none()).pipe(
      Effect.match({
        onFailure: ({ message }) => ({
          refused: toldIn(message),
          isSettled: false,
          switchedOff: [],
          changed: [],
        }),
        onSuccess: (after) => ({
          refused: [],
          isSettled: true,
          switchedOff: switchedOffIn(lintOf(after)),
          changed: changedBetween(before, after),
        }),
      }),
    );
  });

const seenIn = (observations: readonly Observation[]): typeof Seen.Type => {
  const values = pipe(
    observations,
    Arr.map(({ value }) => value),
  );
  return pipe(
    values,
    Arr.findFirst(Schema.is(Seen)),
    Option.getOrElse(() => ({
      refused: pipe(values, Arr.map(String)),
      isSettled: false,
      switchedOff: [],
      changed: [],
    })),
  );
};

/** @hime5 vpa-presets.test.decide.refused */
const REFUSED = "exactly the lines that loosen are refused, each by its name";

/** @hime5 vpa-presets.test.decide.kept */
const KEPT = "what the presets turn on stays on for every file that they check";

oracleProperty({
  id: "vpa-presets.decide.strict",
  owns: [
    "src/compose/decide.ts#verdictIn",
    "src/compose/decide.ts#isSwitchedOff",
    "src/compose/decide.ts#SWITCHED_OFF",
    "src/compose/fields.ts#topicsAt",
    "src/compose/bans.ts#fileTopics",
    "src/compose/sources.ts#readSources",
  ],
  law: {
    statement:
      "A line of a repository that turns a rule or a category off or into a warning, takes files or exports out of a check, gives another value where a preset wrote one or lifts a banned file is refused, wherever and in whatever way it is written, and no other line is refused so; an exception from a preset that does not speak of the subject changes nothing, which fails as well. When settings come out, every rule that the presets turn on is on for every file for which they turn it on, and the lists of files that a tool leaves out and the banned files are those of the presets.",
    authority: "libs/vpa-presets/skills/choose-presets/references/composition.md",
    limits:
      "One preset of the catalog and one of the distributor that agree, a root and one workspace with a direct part, one exception and one preset of their own each. What stays on is read from the settings for three rules and four files.",
  },
  histories: {
    arbitrary: record({ root: writingArb, workspace: writingArb }),
    runs: RUNS,
    fixedSeeds: [RUNS],
    bases: ONE,
    states: Rec.keys(SCENES),
    constructed: pipe(
      Rec.toEntries(SCENES),
      Arr.map(([name, plan]) => ({ name, enters: [name], build: (): Plan => plan })),
    ),
  },
  reached: (plan, observations) => {
    const { isSettled } = seenIn(observations);
    return pipe(
      SCENES,
      Rec.filter(
        (scene, name) => Equal.equals(scene, plan) && isSettled === Rec.has(SETTLEMENTS, name),
      ),
      Rec.keys,
    );
  },
  model: refusedIn,
  driver: (plan, observe) =>
    composedOf(plan).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(COMPOSED, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) => {
    const { refused, switchedOff, changed } = seenIn(observations);
    const kept = pipe(
      switchedOff,
      Arr.filter((text) => !(Str.startsWith(TUNED)(text) && Str.endsWith(".test.ts")(text))),
    );
    return (
      differs(COMPOSED, REFUSED, refused, expected) ??
      differs(COMPOSED, KEPT, kept, []) ??
      differs(COMPOSED, KEPT, changed, []) ??
      pass
    );
  },
  calibrations: [
    {
      name: "lets a rule be switched off",
      law: REFUSED,
      history: { constructed: "a rule, except" },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: COMPOSED,
          value: { refused: [], isSettled: true, switchedOff: [], changed: [] },
        },
      ],
    },
    {
      name: "leaves files out",
      law: KEPT,
      history: { constructed: "nothing written" },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: COMPOSED,
          value: { refused: [], isSettled: true, switchedOff: [], changed: ["y8 ignores"] },
        },
      ],
    },
  ],
});
