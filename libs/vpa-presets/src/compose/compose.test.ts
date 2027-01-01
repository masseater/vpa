import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Equal,
  Formatter,
  Number as Num,
  Option,
  Order as Ord,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  Struct,
  identity,
  pipe,
} from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { definePreset } from "#/define-preset.ts";

import {
  EVERYWHERE,
  WORKSPACE,
  OPTIONS,
  OPPOSITES,
  DISTRIBUTED,
  OWN,
  PASTED,
  CONFIG,
  EVERY_PRESET,
  TESTS,
  SOURCE,
  ABSENT,
  COMPOSED,
  RULES,
  MOST_EXCEPTIONS,
  SILENT_SHARE,
  RUNS,
  ONE,
  SILENT,
  LAWS,
  AUTHORITY,
  LIMITS,
  WALK_LIMITS,
} from "./compose.test.fixture.ts";
import type {
  Area,
  Rule,
  Entries,
  Wanted,
  Aimed,
  PresetPlan,
  SourcePlan,
  Plan,
  Reading,
  Scene,
  Expected,
} from "./compose.test.fixture.ts";
import { composeFrom } from "./compose.ts";

/** @hime5 vpa-presets.test.files.depth */
const DEPTH = 1;

/** @hime5 vpa-presets.test.files.listed */
const LISTED = pipe(
  Arr.cartesianWith(["", WORKSPACE], ["", "src/", "src/x/"], (one, other) => `${one}${other}`),
  Arr.flatMap((folder) => [`${folder}b.ts`, `${folder}b.test.ts`, `${folder}a.ts`]),
);

const isNamedA = (path: string): boolean => path === "a.ts" || Str.endsWith("/a.ts")(path);

const isDirectlyInSource = (path: string): boolean => {
  const [folder, ...below] = Str.split(path, "/");
  return folder === "src" && below.length === DEPTH && Str.endsWith(".ts")(path);
};

/** @hime5 vpa-presets.test.files.globs */
const GLOBS: Readonly<Record<string, (path: string) => boolean>> = {
  [EVERYWHERE]: () => true,
  "src/**": Str.startsWith("src/"),
  "src/*.ts": isDirectlyInSource,
  "**/*.test.ts": Str.endsWith(".test.ts"),
  "**/a.ts": isNamedA,
};

const covers =
  (path: string) =>
  (glob: string): boolean => {
    if (Str.startsWith(WORKSPACE)(glob)) {
      const below = Str.slice(WORKSPACE.length);
      return Str.startsWith(WORKSPACE)(path) && covers(below(path))(below(glob));
    }
    return pipe(
      Rec.get(GLOBS, glob),
      Option.exists((isCovered) => isCovered(path)),
    );
  };

const isIn =
  (path: string) =>
  ({ files, excludeFiles }: Area): boolean =>
    pipe(files, Arr.some(covers(path))) && !pipe(excludeFiles, Arr.some(covers(path)));

const areaText = ({ files, excludeFiles }: Area): string => {
  if (Equal.equals(files, [EVERYWHERE]) && Arr.isReadonlyArrayEmpty(excludeFiles)) {
    return "";
  }
  const [excluded = " "] = pipe(
    excludeFiles,
    Arr.map((glob) => `（${glob} を除く）`),
  );
  return ` ${Arr.join(files, "、")}${excluded}に`;
};

/** @hime5 vpa-presets.test.compose.entry */
const Entry = Schema.Union([
  Schema.Literals(["off", "warn", "error"]),
  Schema.Tuple([Schema.Literal("error"), Schema.Struct({ max: Schema.String })]).pipe(
    Schema.mutable,
  ),
]);

/** @hime5 vpa-presets.test.compose.written-rules */
const Rules = Schema.Record(Schema.String, Entry);

/** @hime5 vpa-presets.test.compose.written-globs */
const Globs = Schema.String.pipe(Schema.Array, Schema.mutable);

/** @hime5 vpa-presets.test.compose.override */
const Override = Schema.Struct({
  files: Globs,
  excludeFiles: Globs.pipe(Schema.optionalKey),
  rules: Rules,
});

/** @hime5 vpa-presets.test.compose.lint */
const Lint = Schema.Struct({
  plugins: Schema.Literal("eslint").pipe(Schema.Array, Schema.mutable, Schema.optionalKey),
  categories: Schema.Record(Schema.String, Schema.Literal("error")).pipe(Schema.optionalKey),
  rules: Rules.pipe(Schema.optionalKey),
  overrides: Override.pipe(Schema.Array, Schema.mutable, Schema.optionalKey),
});

/** @hime5 vpa-presets.test.compose.part */
const Part = Schema.Struct({ lint: Lint });

/** @hime5 vpa-presets.test.compose.exceptions */
const Exceptions = Schema.Record(Schema.String, Schema.Record(Schema.String, Part));

/** @hime5 vpa-presets.test.compose.pasted */
const Pasted = Schema.fromJsonString(Exceptions);

/** @hime5 vpa-presets.test.compose.defined */
const Defined = Schema.fromJsonString(Schema.Struct({ parts: Part }));

/** @hime5 vpa-presets.test.compose.seen */
const Seen = Schema.Struct({ message: Schema.String, lint: Lint });

/** @hime5 vpa-presets.test.compose.walked */
const Walked = Schema.Struct({ end: Schema.String, complaints: Globs, missed: Globs });

type LintValue = typeof Lint.Type;

type SeenValue = typeof Seen.Type;

type Excepted = typeof Exceptions.Type;

/** @hime5 vpa-presets.test.compose.written-preset */
interface WrittenPreset {
  readonly lint: LintValue;
  readonly except: Readonly<Record<string, typeof Part.Type>>;
}

/** @hime5 vpa-presets.test.compose.written-presets */
type WrittenPresets = Readonly<Record<string, WrittenPreset>>;

/** @hime5 vpa-presets.test.compose.written-source */
interface WrittenSource {
  readonly name: string;
  readonly start: string;
  readonly isDistributor: boolean;
  readonly enabled: readonly string[];
  readonly locals: WrittenPresets;
  readonly except: Excepted;
  readonly direct: LintValue;
}

/** @hime5 vpa-presets.test.compose.setup */
interface Setup {
  readonly presets: WrittenPresets;
  readonly sources: readonly WrittenSource[];
}

/** @hime5 vpa-presets.test.compose.speaker */
interface Speaker {
  readonly isRepository: boolean;
  readonly by: string;
  readonly target: string;
  readonly voice: string;
  readonly start: string;
  readonly lint: LintValue;
}

/** @hime5 vpa-presets.test.compose.line */
interface Line extends Area {
  readonly entry: Readonly<typeof Entry.Type>;
}

/** @hime5 vpa-presets.test.compose.said */
interface Said extends Speaker {
  readonly value: string;
  readonly side: string;
  readonly isWeak: boolean;
}

/** @hime5 vpa-presets.test.compose.cell */
interface Cell {
  readonly path: string;
  readonly asked: readonly Said[];
  readonly own: readonly Said[];
}

/** @hime5 vpa-presets.test.compose.told */
interface Told {
  readonly kind: string;
  readonly rules: readonly Rule[];
  readonly example: Option.Option<string>;
  readonly sides: readonly string[];
  readonly lines: readonly string[];
}

/** @hime5 vpa-presets.test.compose.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-presets.test.compose.on */
const ON = Formatter.format("error");

/** @hime5 vpa-presets.test.compose.switched-off */
const SWITCHED_OFF = [Formatter.format("off"), Formatter.format("warn")];

/** @hime5 vpa-presets.test.compose.every-category */
const EVERY_CATEGORY = Rec.fromIterableWith(
  ["correctness", "suspicious", "pedantic", "perf", "style", "restriction", "nursery"],
  (name): readonly [string, "error"] => [name, "error"],
);

/** @hime5 vpa-presets.test.compose.entry-arb */
const entryArb = constantFrom(
  ...Arr.replicate(ABSENT, SILENT_SHARE),
  "off",
  "warn",
  "error",
  "error",
  ...OPTIONS,
);

/** @hime5 vpa-presets.test.compose.entries-arb */
const entriesArb = record({ one: entryArb, other: entryArb });

/** @hime5 vpa-presets.test.compose.wanted-model */
const WANTED_MODEL = {
  everywhere: entriesArb,
  inside: entriesArb,
  files: constantFrom(...Rec.keys(GLOBS)),
  excluded: constantFrom(ABSENT, ...Rec.keys(GLOBS)),
};

/** @hime5 vpa-presets.test.compose.wanted-arb */
const wantedArb = record(WANTED_MODEL);

/** @hime5 vpa-presets.test.compose.aimed-arb */
const aimedArb = record({
  ...WANTED_MODEL,
  target: constantFrom("alpha", "beta", DISTRIBUTED, OWN, EVERY_PRESET),
  isOpposite: boolean(),
});

/** @hime5 vpa-presets.test.compose.preset-arb */
const presetArb = record({ part: wantedArb, made: aimedArb });

/** @hime5 vpa-presets.test.compose.seldom-arb */
const seldomArb = constantFrom(false, false, true);

/** @hime5 vpa-presets.test.compose.source-arb */
const sourceArb = record({
  isAlpha: boolean(),
  isBeta: boolean(),
  own: array(aimedArb, { maxLength: MOST_EXCEPTIONS }),
  isLocal: seldomArb,
  local: presetArb,
  isDirect: seldomArb,
  direct: wantedArb,
});

/** @hime5 vpa-presets.test.compose.plan-arb */
const planArb = record({
  isStrict: boolean(),
  alpha: presetArb,
  beta: presetArb,
  gamma: presetArb,
  root: sourceArb,
  workspace: sourceArb,
});

const ruleName = (rule: Rule): string => `eslint/${rule}`;

const reasonOf = (name: string): string => `${name} thinks so`;

const entryFor = (word: string): Option.Option<typeof Entry.Type> => {
  if (word === "off" || word === "warn" || word === "error") {
    return Option.some(word);
  }
  return pipe(
    Option.liftPredicate(word, (given) => given !== ABSENT),
    Option.map((max) => ["error", { max }]),
  );
};

const rulesFor = ({ one, other }: Entries): typeof Rules.Type =>
  Rec.getSomes({ [ruleName("one")]: entryFor(one), [ruleName("other")]: entryFor(other) });

const lintFor = ({ everywhere, inside, files, excluded }: Wanted): LintValue => {
  const rules = rulesFor(everywhere);
  const override = {
    files: [files],
    ...(excluded !== ABSENT && { excludeFiles: [excluded] }),
    rules: rulesFor(inside),
  };
  return {
    ...(!Rec.isEmptyReadonlyRecord(rules) && { rules }),
    ...(!Rec.isEmptyReadonlyRecord(override.rules) && { overrides: [override] }),
  };
};

const isBlank = ({ rules = {}, overrides = [] }: LintValue): boolean =>
  Rec.isEmptyReadonlyRecord(rules) && Arr.isReadonlyArrayEmpty(overrides);

const opposite = (entries: Entries): Entries =>
  pipe(
    entries,
    Rec.map((word) =>
      pipe(
        Rec.get(OPPOSITES, word),
        Option.getOrElse(() => ABSENT),
      ),
    ),
  );

const againstTarget = (plan: Plan, aimed: Aimed): LintValue => {
  const { alpha, beta, gamma } = plan;
  const presets: Readonly<Record<string, PresetPlan>> = { alpha, beta, [DISTRIBUTED]: gamma };
  const part = pipe(
    Rec.get(presets, aimed.target),
    Option.filter(() => aimed.isOpposite),
    Option.map(({ part: { everywhere, inside, ...place } }) => ({
      ...place,
      everywhere: opposite(everywhere),
      inside: opposite(inside),
    })),
  );
  return pipe(
    part,
    Option.getOrElse(() => aimed),
    lintFor,
  );
};

const writtenAs =
  (plan: Plan, name: string) =>
  ({ part, made }: PresetPlan): WrittenPreset => {
    const lint = againstTarget(plan, made);
    return {
      lint: {
        ...(name !== OWN && { plugins: ["eslint"] }),
        ...(plan.isStrict && name === "alpha" && { categories: EVERY_CATEGORY }),
        ...lintFor(part),
      },
      except: { ...(made.target !== name && !isBlank(lint) && { [made.target]: { lint } }) },
    };
  };

const sourceFor =
  (plan: Plan) =>
  (start: string, given: SourcePlan): WrittenSource => {
    const { isAlpha, isBeta, isLocal, isDirect } = given;
    const except = pipe(
      given.own,
      Arr.map((aimed, index) => ({
        target: aimed.target,
        index,
        lint: againstTarget(plan, aimed),
      })),
      Arr.filter(({ lint }) => !isBlank(lint)),
      Arr.groupBy(({ target }) => target),
      Rec.map(Rec.fromIterableWith(({ index, lint }) => [`case ${index}`, { lint }])),
    );
    return {
      name: `${start}${CONFIG}`,
      start,
      isDistributor: false,
      enabled: [
        ...Arr.liftPredicate(() => isAlpha)("alpha"),
        ...Arr.liftPredicate(() => isBeta)("beta"),
      ],
      locals: { ...(isLocal && { [OWN]: writtenAs(plan, OWN)(given.local) }) },
      except,
      direct: { ...(isDirect && lintFor(given.direct)) },
    };
  };

const setupOf = (plan: Plan): Setup => {
  const distributor = {
    name: "distributor",
    start: "",
    isDistributor: true,
    enabled: [],
    locals: { [DISTRIBUTED]: writtenAs(plan, DISTRIBUTED)(plan.gamma) },
    except: {},
    direct: {},
  };
  const written = sourceFor(plan);
  return {
    presets: {
      alpha: writtenAs(plan, "alpha")(plan.alpha),
      beta: writtenAs(plan, "beta")(plan.beta),
    },
    sources: [
      distributor,
      written("", { ...plan.root, isAlpha: true }),
      written(WORKSPACE, plan.workspace),
    ],
  };
};

const partVoice = (name: string): string => `${name}「${reasonOf(name)}」`;

const exceptionVoice = (by: string, target: string, reason: string): string =>
  `${by} の except › ${target}「${reason}」`;

const directVoice = (by: string): string => `${by} `;

const presetSpeakers =
  (isRepository: boolean, start: string) =>
  ([by, { lint, except }]: readonly [string, WrittenPreset]): readonly Speaker[] => [
    { isRepository, by, target: "", voice: partVoice(by), start, lint },
    ...pipe(
      Rec.toEntries(except),
      Arr.map(([target, made]) => {
        const voice = exceptionVoice(by, target, reasonOf(by));
        return { isRepository, by, target, voice, start, lint: made.lint };
      }),
    ),
  ];

const ownSpeakers = ({ name: by, start, except, direct }: WrittenSource): readonly Speaker[] => [
  { isRepository: true, by, target: "", voice: directVoice(by), start, lint: direct },
  ...pipe(
    Rec.toEntries(except),
    Arr.flatMap(([target, reasons]) =>
      pipe(
        Rec.toEntries(reasons),
        Arr.map(([reason, { lint }]) => {
          const voice = exceptionVoice(by, target, reason);
          return { isRepository: true, by, target, voice, start, lint };
        }),
      ),
    ),
  ),
];

const speakersIn = ({ presets, sources }: Setup): readonly Speaker[] =>
  pipe(
    sources,
    Arr.flatMap((source) => {
      const enabled = pipe(
        Rec.toEntries(presets),
        Arr.filter(([name]) => Arr.contains(source.enabled, name)),
      );
      const { isDistributor, start, locals } = source;
      return [
        ...pipe(enabled, Arr.flatMap(presetSpeakers(false, start))),
        ...pipe(Rec.toEntries(locals), Arr.flatMap(presetSpeakers(!isDistributor, start))),
        ...ownSpeakers(source),
      ];
    }),
  );

const linesOf = ({ lint, start }: Pick<Speaker, "lint" | "start">, rule: Rule): readonly Line[] => {
  const { rules = {}, overrides = [] } = lint;
  const located = Arr.map((glob: string) => `${start}${glob}`);
  const whole: typeof Override.Type = { files: [EVERYWHERE], rules };
  return pipe(
    [whole, ...overrides],
    Arr.flatMap(({ files, excludeFiles = [], rules: given }) => {
      const entry = Rec.get(given, ruleName(rule));
      const area = { files: located(files), excludeFiles: located(excludeFiles) };
      return pipe(
        Option.toArray(entry),
        Arr.map((written) => ({ ...area, entry: written })),
      );
    }),
  );
};

const saidWith = (speaker: Speaker, area: Area, value: string): Said => {
  const side = `${value} … ${speaker.voice}が${areaText(area)}求める`;
  return { ...speaker, value, side, isWeak: false };
};

const saidOn =
  (rule: Rule) =>
  (speaker: Speaker): readonly Said[] =>
    pipe(
      linesOf(speaker, rule),
      Arr.map((line) => saidWith(speaker, line, Formatter.format(line.entry))),
    );

const isStrictIn = ({ lint }: Speaker): boolean => "categories" in lint;

const saidAt =
  (path: string, rule: Rule) =>
  (speaker: Speaker): readonly Said[] => {
    const own = { files: [`${speaker.start}${EVERYWHERE}`], excludeFiles: [] };
    const isWeak = isStrictIn(speaker) && isIn(path)(own);
    return pipe(
      linesOf(speaker, rule),
      Arr.filter(isIn(path)),
      Arr.last,
      Option.match({
        onNone: () =>
          Arr.liftPredicate(() => isWeak)({ ...saidWith(speaker, own, ON), isWeak: true }),
        onSome: (line) => [saidWith(speaker, line, Formatter.format(line.entry))],
      }),
    );
  };

const isPresetPart = ({ by, target, voice }: Speaker): boolean =>
  target === "" && voice !== directVoice(by);

const replaces =
  (one: Speaker) =>
  (other: Speaker): boolean =>
    Arr.contains([other.by, EVERY_PRESET], one.target) &&
    ((one.isRepository && !other.isRepository) ||
      (one.isRepository === other.isRepository && isPresetPart(other)));

const heardOn = (speakers: readonly Speaker[], rule: Rule): readonly Speaker[] => {
  const speaking = pipe(
    speakers,
    Arr.filter(
      (speaker) => isStrictIn(speaker) || Arr.isReadonlyArrayNonEmpty(linesOf(speaker, rule)),
    ),
  );
  const asking = pipe(
    speaking,
    Arr.filter((one) => one.target === "" || pipe(speaking, Arr.some(replaces(one)))),
  );
  return pipe(
    speakers,
    Arr.filter((one) => one.target === "" || pipe(asking, Arr.some(replaces(one)))),
  );
};

const standing = (sides: readonly Said[]): readonly Said[] => {
  const isReplaced = (one: Said): boolean =>
    pipe(
      sides,
      Arr.some((other) => other.value !== one.value && (one.isWeak || replaces(other)(one))),
    );
  return pipe(sides, Arr.filter(Predicate.not(isReplaced)));
};

const cellAt =
  (speakers: readonly Speaker[], rule: Rule) =>
  (path: string): Cell => {
    const said = pipe(heardOn(speakers, rule), Arr.flatMap(saidAt(path, rule)));
    return {
      path,
      asked: pipe(
        said,
        Arr.filter(({ isRepository }) => !isRepository),
        standing,
      ),
      own: pipe(
        said,
        Arr.filter(({ isRepository }) => isRepository),
      ),
    };
  };

const inOrder = (texts: readonly string[]): readonly string[] =>
  pipe(Arr.dedupe(texts), Arr.sortWith(identity, Ord.String));

const valuesOf = (said: readonly Said[]): readonly string[] =>
  pipe(
    said,
    Arr.map(({ value }) => value),
    inOrder,
  );

const sidesOf = (said: readonly Said[]): readonly string[] =>
  pipe(
    said,
    Arr.map(({ side }) => side),
    inOrder,
  );

const claim = (kind: string, rule: Rule, sides: readonly string[]): string =>
  `${kind} ${rule}: ${Arr.join(sides, "; ")}`;

const clashesAmong = (rule: Rule, met: readonly (readonly Said[])[]): readonly string[] =>
  pipe(
    met,
    Arr.filter((said) => valuesOf(said).length > ONE),
    Arr.map((said) => claim("clash", rule, sidesOf(said))),
  );

/** @hime5 vpa-presets.test.compose.judged-rule */
interface JudgedRule {
  readonly rule: Rule;
  readonly cells: readonly Cell[];
  readonly isRuled: boolean;
}

const isUnnamedBy =
  (one: Said) =>
  ({ asked, own }: Cell): boolean =>
    Arr.contains(sidesOf(standing(own)), one.side) &&
    pipe(
      asked,
      Arr.filter(({ value, isWeak }) => value !== one.value && !isWeak),
      Arr.some(
        (side) =>
          !pipe(
            own,
            Arr.some((mine) => replaces(mine)(side)),
          ),
      ),
    );

const isRepeatedBy =
  (speaker: Speaker, rule: Rule) =>
  ({ path, asked, own }: Cell): boolean => {
    const [value = "", earlier] = pipe(
      linesOf(speaker, rule),
      Arr.filter(isIn(path)),
      Arr.reverse,
      Arr.dedupe,
      Arr.map(({ entry }) => Formatter.format(entry)),
    );
    const relaxed = pipe(own, Arr.filter(replaces(speaker)));
    const under = pipe(
      Option.fromUndefinedOr(earlier),
      Option.match({ onNone: () => valuesOf([...asked, ...relaxed]), onSome: Arr.of }),
    );
    return Equal.equals(under, [value]);
  };

const metIn =
  (cells: readonly Cell[]) =>
  (one: Said): readonly Cell[] =>
    pipe(
      cells,
      Arr.filter(({ own }) => Arr.contains(sidesOf(own), one.side)),
    );

const differingIn =
  (cells: readonly Cell[]) =>
  (one: Said): readonly Said[] =>
    pipe(
      metIn(cells)(one),
      Arr.flatMap(({ asked }) => asked),
      Arr.filter(({ value }) => value !== one.value),
    );

const judgedIn =
  ({ rule, cells, isRuled }: JudgedRule) =>
  (speaker: Speaker): readonly string[] => {
    const all = saidOn(rule)(speaker);
    const naming = pipe(
      all,
      Arr.flatMap(differingIn(cells)),
      Arr.filter(({ isWeak }) => !isWeak),
    );
    const isUnreasoned = isRuled && speaker.voice === directVoice(speaker.by);
    const kindsOf = (one: Said): readonly (readonly [string, boolean, readonly Said[]])[] => {
      const met = metIn(cells)(one);
      const differing = differingIn(cells)(one);
      const isMisplaced = isUnreasoned || pipe(met, Arr.some(isUnnamedBy(one)));
      return [
        ["idle", pipe(met, Arr.every(isRepeatedBy(speaker, rule))), [one]],
        ["refused", isRuled && Arr.contains(SWITCHED_OFF, one.value), [one, ...differing]],
        ["except", isMisplaced && Arr.isReadonlyArrayNonEmpty(naming), [...all, ...naming]],
        ["local", isMisplaced, all],
      ];
    };
    return pipe(
      all,
      Arr.map(kindsOf),
      Arr.flatMap((kinds) =>
        pipe(
          kinds,
          Arr.filter(([, isSo]) => isSo),
          Arr.take(ONE),
        ),
      ),
      Arr.map(([kind, , sides]) => claim(kind, rule, sidesOf(sides))),
    );
  };

const isRuling = (speaker: Speaker): boolean =>
  !speaker.isRepository && speaker.target === "" && (isStrictIn(speaker) || !isBlank(speaker.lint));

const claimsFor =
  (speakers: readonly Speaker[]) =>
  (rule: Rule): readonly string[] => {
    const cells = pipe(LISTED, Arr.map(cellAt(speakers, rule)));
    const isRuled = pipe(speakers, Arr.some(isRuling));
    const judged = pipe(
      speakers,
      Arr.filter(({ isRepository }) => isRepository),
      Arr.flatMap(judgedIn({ rule, cells, isRuled })),
    );
    const steps = [
      pipe(judged, Arr.filter(Str.startsWith("refused"))),
      clashesAmong(
        rule,
        pipe(
          cells,
          Arr.map(({ asked }) => asked),
        ),
      ),
      clashesAmong(
        rule,
        pipe(
          cells,
          Arr.map(({ own }) => standing(own)),
        ),
      ),
      pipe(judged, Arr.filter(Str.startsWith("idle"))),
      judged,
    ];
    return pipe(
      steps,
      Arr.findFirst(Arr.isReadonlyArrayNonEmpty),
      Option.getOrElse((): readonly string[] => []),
    );
  };

const valueText = ({ asked, own }: Cell): string => {
  const deciding = pipe(
    [valuesOf(standing(own)), valuesOf(asked)],
    Arr.findFirst(Arr.isReadonlyArrayNonEmpty),
  );
  return Arr.join(
    Option.getOrElse(deciding, () => []),
    " ",
  );
};

/** @hime5 vpa-presets.test.compose.kinds */
const KINDS: Readonly<Record<string, string>> = {
  が食い違う: "clash",
  "は、リポジトリからは緩められない": "refused",
  "は、理由を付けて except に書く": "except",
  "は、理由を付けて presets に書く": "local",
  "に、何も変えない行がある": "idle",
  "は、オプションを消せない": "options",
};

const toldOf = (text: string): Told => {
  const [head, ...lines] = pipe(Str.split(text, "\n"), Arr.map(Str.trim));
  const [, ...examples] = Str.split(head, "例: ");
  return {
    kind: pipe(
      KINDS,
      Rec.filter((_kind, mark) => Str.includes(mark)(head)),
      Rec.values,
      Arr.join(" "),
    ),
    rules: pipe(
      RULES,
      Arr.filter((rule) => Str.includes(ruleName(rule))(head)),
    ),
    example: Arr.head(examples),
    sides: pipe(lines, Arr.filter(Str.includes(" … ")), inOrder),
    lines,
  };
};

const toldIn = (message: string): readonly Told[] =>
  pipe(Str.split(message, "\n\n"), Arr.drop(ONE), Arr.map(toldOf));

const claimsOf = ({ kind, rules, sides }: Told): readonly string[] =>
  pipe(
    rules,
    Arr.map((rule) => claim(kind, rule, sides)),
  );

const isMisleading =
  (speakers: readonly Speaker[]) =>
  ({ kind, rules, example, sides }: Told): boolean =>
    kind === "clash" &&
    pipe(
      rules,
      Arr.some((rule) => {
        const isShownAt = (path: string): boolean => {
          const { asked, own } = cellAt(speakers, rule)(path);
          return pipe(
            [sidesOf(asked), sidesOf(standing(own))],
            Arr.some((shown) => Equal.equals(shown, sides)),
          );
        };
        return !pipe(
          Option.match(example, { onNone: () => LISTED, onSome: (path) => [path] }),
          Arr.every(isShownAt),
        );
      }),
    );

const isUnjustified =
  (speakers: readonly Speaker[]) =>
  ({ rules }: Told): boolean =>
    pipe(
      rules,
      Arr.some((rule) => {
        const lines = pipe(
          speakers,
          Arr.flatMap((speaker) => linesOf(speaker, rule)),
          Arr.filter(({ entry }) => Arr.isArray(entry)),
        );
        const isBareOverOptions = ({ path, ...said }: Cell): boolean =>
          Arr.contains([ON, Formatter.format("warn")], valueText({ path, ...said })) &&
          pipe(lines, Arr.some(isIn(path)));
        return !pipe(LISTED, Arr.map(cellAt(speakers, rule)), Arr.some(isBareOverOptions));
      }),
    );

const optionsIn = (lines: readonly Line[]): readonly string[] =>
  pipe(
    lines,
    Arr.filter(({ entry }) => Arr.isArray(entry)),
    Arr.map(({ entry }) => Formatter.format(entry)),
    Arr.takeRight(ONE),
  );

const readingsAt = (lint: LintValue, rule: Rule, path: string): readonly string[] => {
  const lines = pipe(linesOf({ lint, start: "" }, rule), Arr.filter(isIn(path)));
  const last = pipe(
    Arr.last(lines),
    Option.map(({ entry }) => Formatter.format(entry)),
  );
  if (Option.isNone(last)) {
    return pipe(
      ["", ON],
      Arr.filter((value) => "categories" in lint === (value === ON)),
    );
  }
  return [
    last.value,
    ...pipe(
      optionsIn(lines),
      Arr.filter(() => last.value === ON),
    ),
  ];
};

const isHeld =
  (lint: LintValue) =>
  ({ rule, path, value }: Reading): boolean =>
    pipe(
      readingsAt(lint, rule, path),
      Arr.every((read) => read === value),
    );

const filled = (given: Readonly<Record<string, object>>): Readonly<Record<string, object>> =>
  pipe(
    given,
    Rec.filter((value) => !Equal.equals(value, {}) && !Equal.equals(value, [])),
  );

const partsOf = ({ lint }: typeof Part.Type): object => filled({ lint: filled(lint) });

const configOf = ({ enabled, locals, except, direct }: WrittenSource): object => ({
  presets: {
    ...Rec.fromIterableWith(enabled, (name) => [name, true]),
    ...pipe(
      locals,
      Rec.map(({ lint, except: made }, name) =>
        definePreset({
          reason: reasonOf(name),
          parts: partsOf({ lint }),
          except: pipe(made, Rec.map(partsOf), filled),
        }),
      ),
    ),
    except: pipe(
      except,
      Rec.map((reasons) => pipe(reasons, Rec.map(partsOf), filled)),
      filled,
    ),
  },
  ...partsOf({ lint: direct }),
});

const lintIn = (config: object): LintValue =>
  pipe(
    Option.liftPredicate(config, Schema.is(Part)),
    Option.match({ onNone: () => ({}), onSome: ({ lint }) => lint }),
  );

const composedOf = ({ presets, sources }: Setup): Effect.Effect<SeenValue> => {
  const catalog = pipe(
    presets,
    Rec.map(({ lint, except }, name) =>
      definePreset({ reason: reasonOf(name), parts: { lint }, except }),
    ),
  );
  const given = pipe(
    sources,
    Arr.map((source) => ({
      name: source.name,
      directory: pipe(Str.split(source.start, "/"), Arr.dropRight(ONE), Arr.join("/")),
      isDistributor: source.isDistributor,
      config: configOf(source),
    })),
  );
  return composeFrom(catalog)(given, Option.none()).pipe(
    Effect.match({
      onFailure: ({ message }) => ({ message, lint: {} }),
      onSuccess: (config) => ({ message: "", lint: lintIn(config) }),
    }),
  );
};

const observed =
  (read: (plan: Plan) => Effect.Effect<unknown>) =>
  (plan: Plan, observe: (checkpoint: string, value: unknown) => void): Promise<void> =>
    Effect.suspend(() => read(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(COMPOSED, value);
        }),
      ),
      Effect.runPromise,
    );

const observedIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.head,
    Option.getOrElse(() => "nothing observed"),
  );

const seenIn = (observations: readonly Observation[]): SeenValue =>
  pipe(
    Option.liftPredicate(observedIn(observations), Schema.is(Seen)),
    Option.getOrElse(() => ({ message: "nothing seen", lint: {} })),
  );

const wanting = (word: string, files: string = EVERYWHERE): Wanted => ({
  ...SILENT,
  inside: { one: word, other: ABSENT },
  files,
});

const against = (target: string, wanted: Wanted): Aimed => ({
  ...wanted,
  target,
  isOpposite: false,
});

const naming = (target: string, word: string, files?: string): Aimed =>
  against(target, wanting(word, files));

const presetWith = (part: Wanted, made: Wanted = SILENT): PresetPlan => ({
  part,
  made: against("alpha", made),
});

const asking = (word: string, files: string): PresetPlan => presetWith(wanting(word, files));

const sourceWith = (given: Partial<SourcePlan>): SourcePlan => ({
  isAlpha: false,
  isBeta: false,
  own: [],
  isLocal: "local" in given,
  local: presetWith(SILENT),
  isDirect: "direct" in given,
  direct: SILENT,
  ...given,
});

const planWith = (given: Partial<Plan>): Plan => ({
  isStrict: false,
  alpha: presetWith(SILENT),
  beta: presetWith(SILENT),
  gamma: presetWith(SILENT),
  root: sourceWith({ isBeta: true }),
  workspace: sourceWith({}),
  ...given,
});

/** @hime5 vpa-presets.test.compose.few */
const FEW = Formatter.format(["error", { max: "few" }]);

/** @hime5 vpa-presets.test.compose.many */
const MANY = Formatter.format(["error", { max: "many" }]);

/** @hime5 vpa-presets.test.compose.own-few */
const OWN_FEW = presetWith(wanting("few"));

/** @hime5 vpa-presets.test.compose.over-own */
const OVER_OWN = against(OWN, {
  ...wanting("many", SOURCE),
  everywhere: { one: "error", other: ABSENT },
});

/** @hime5 vpa-presets.test.compose.refusals */
const REFUSALS: Readonly<Record<string, Scene>> = {
  "two presets that contradict each other where their files meet": {
    plan: planWith({
      alpha: presetWith(wanting("off", SOURCE)),
      beta: presetWith(wanting("error", TESTS)),
    }),
    claims: [
      `clash one: "error" … beta「beta thinks so」が ${TESTS} に求める; "off" … alpha「alpha thinks so」が ${SOURCE} に求める`,
    ],
    path: "src/b.test.ts",
    value: `${ON} "off"`,
  },
  "a workspace that switches off what a preset asks for": {
    plan: planWith({
      alpha: presetWith(wanting("error")),
      workspace: sourceWith({ own: [naming("alpha", "off")] }),
    }),
    claims: [
      `refused one: "error" … alpha「alpha thinks so」が求める; "off" … ${WORKSPACE}${CONFIG} の except › alpha「case 0」が ${WORKSPACE}** に求める`,
    ],
    path: "libs/a/b.ts",
    value: `"off"`,
  },
  "a preset of the repository that switches off what no preset asks for": {
    plan: planWith({
      alpha: presetWith(wanting("error", "**/a.ts")),
      root: sourceWith({ local: asking("warn", TESTS) }),
    }),
    claims: [`refused one: "warn" … ${OWN}「${OWN} thinks so」が ${TESTS} に求める`],
    path: "b.test.ts",
    value: `"warn"`,
  },
  "a value that no preset asks for, written without a reason": {
    plan: planWith({
      alpha: presetWith(wanting("error", "**/a.ts")),
      root: sourceWith({ direct: wanting("few", TESTS) }),
    }),
    claims: [`local one: ${FEW} … ${CONFIG} が ${TESTS} に求める`],
    path: "b.test.ts",
    value: FEW,
  },
  "an exception that names one of two presets": {
    plan: planWith({
      alpha: presetWith(wanting("error")),
      beta: presetWith(wanting("error")),
      root: sourceWith({ isBeta: true, own: [naming("alpha", "few", SOURCE)] }),
    }),
    claims: [
      `except one: "error" … alpha「alpha thinks so」が求める; "error" … beta「beta thinks so」が求める; ${FEW} … ${CONFIG} の except › alpha「case 0」が ${SOURCE} に求める`,
    ],
    path: "src/a.ts",
    value: FEW,
  },
  "an exception that is needed for a preset of the repository too": {
    plan: planWith({
      isStrict: true,
      gamma: asking("warn", SOURCE),
      root: sourceWith({
        local: OWN_FEW,
        own: [OVER_OWN],
      }),
    }),
    claims: [
      `except one: "error" … ${CONFIG} の except › ${OWN}「case 0」が求める; "warn" … ${DISTRIBUTED}「${DISTRIBUTED} thinks so」が ${SOURCE} に求める; ${MANY} … ${CONFIG} の except › ${OWN}「case 0」が ${SOURCE} に求める`,
    ],
    path: "b.ts",
    value: ON,
  },
  "two exceptions that contradict each other": {
    plan: planWith({
      alpha: presetWith(wanting("error")),
      beta: presetWith(wanting("error")),
      root: sourceWith({ isBeta: true, own: [naming("alpha", "few"), naming("beta", "many")] }),
    }),
    claims: [
      `clash one: ${FEW} … ${CONFIG} の except › alpha「case 0」が求める; ${MANY} … ${CONFIG} の except › beta「case 1」が求める`,
    ],
    path: "b.ts",
    value: `${FEW} ${MANY}`,
  },
};

/** @hime5 vpa-presets.test.compose.settlements */
const SETTLEMENTS: Readonly<Record<string, Scene>> = {
  "options that an exception would take away": {
    plan: planWith({
      alpha: presetWith(wanting("few")),
      beta: presetWith(SILENT, wanting("error", TESTS)),
    }),
    claims: [],
    path: "b.test.ts",
    value: ON,
  },
  "an exception that a preset makes": {
    plan: planWith({
      alpha: presetWith(wanting("error")),
      beta: presetWith(SILENT, wanting("off", TESTS)),
    }),
    claims: [],
    path: "src/b.test.ts",
    value: `"off"`,
  },
  "an exception of a workspace": {
    plan: planWith({
      alpha: presetWith(wanting("error")),
      workspace: sourceWith({ own: [naming("alpha", "few")] }),
    }),
    claims: [],
    path: "libs/a/b.ts",
    value: FEW,
  },
  "an exception from a preset of the distributor": {
    plan: planWith({
      gamma: presetWith(wanting("off")),
      root: sourceWith({ own: [naming(DISTRIBUTED, "error", SOURCE)] }),
    }),
    claims: [],
    path: "src/a.ts",
    value: ON,
  },
  "a rule that the repository adds": {
    plan: planWith({
      alpha: presetWith(wanting("error", "**/a.ts")),
      root: sourceWith({ local: asking("few", TESTS) }),
    }),
    claims: [],
    path: "b.test.ts",
    value: FEW,
  },
  "a category that gives way to a rule": {
    plan: planWith({ isStrict: true, beta: presetWith(wanting("off", TESTS)) }),
    claims: [],
    path: "b.test.ts",
    value: `"off"`,
  },
  "one demand on two rules": {
    plan: planWith({
      alpha: presetWith({ ...SILENT, inside: { one: "few", other: "few" }, files: SOURCE }),
    }),
    claims: [],
    path: "src/a.ts",
    value: FEW,
  },
};

/** @hime5 vpa-presets.test.compose.scenes */
const SCENES = { ...REFUSALS, ...SETTLEMENTS };

/** @hime5 vpa-presets.test.compose.histories */
const HISTORIES = {
  arbitrary: planArb,
  runs: RUNS,
  fixedSeeds: FIXED_SEEDS,
  bases: ONE,
  states: Rec.keys(SCENES),
  constructed: pipe(
    Rec.toEntries(SCENES),
    Arr.map(([name, { plan }]) => ({ name, enters: [name], build: (): Plan => plan })),
  ),
};

const readingsFor = (speakers: readonly Speaker[]): readonly Reading[] =>
  Arr.cartesianWith(RULES, LISTED, (rule, path) => ({
    rule,
    path,
    value: valueText(cellAt(speakers, rule)(path)),
  }));

const missedIn = (readings: readonly Reading[], { message, lint }: SeenValue): readonly string[] =>
  pipe(
    readings,
    Arr.filter((reading) => message === "" && !isHeld(lint)(reading)),
    Arr.map(({ rule, path, value }) => `${rule} on ${path}: ${value}`),
  );

const expectedFrom = (plan: Plan): Expected => {
  const speakers = speakersIn(setupOf(plan));
  return {
    claims: pipe(RULES, Arr.flatMap(claimsFor(speakers)), inOrder),
    readings: readingsFor(speakers),
  };
};

const scenesIn = (plan: Plan, expected: Expected): readonly string[] =>
  pipe(
    SCENES,
    Rec.filter(({ plan: wanted, claims, path, value }) => {
      const reading: Reading = { rule: "one", path, value };
      return (
        Equal.equals(plan, wanted) &&
        Equal.equals(expected.claims, claims) &&
        Arr.contains(expected.readings, reading)
      );
    }),
    Rec.keys,
  );

/** @hime5 vpa-presets.test.compose.holds */
const HOLDS = "every demand that stands holds in the settings that come out";

/** @hime5 vpa-presets.test.compose.told-exactly */
const TOLD_EXACTLY = "each line that has to change is told, with its sides, and nothing else";

/** @hime5 vpa-presets.test.compose.shown-truly */
const SHOWN_TRULY = "the example of a contradiction is a file on which exactly its sides disagree";

/** @hime5 vpa-presets.test.compose.kept-options */
const KEPT_OPTIONS = "options are in the way only where a demand without options lies over them";

const isAboutOptions = ({ kind }: Told): boolean => kind === "options";

oracleProperty({
  id: "vpa-presets.compose.holds",
  owns: [
    "src/compose/compose.ts#composeFrom",
    "src/compose/speaker.ts#relaxes",
    "src/compose/speaker.ts#isHeardIn",
    "src/compose/section.ts#opened",
    "src/compose/decide.ts#standingIn",
    "src/compose/decide.ts#verdictIn",
    "src/compose/settle.ts#settled",
    "src/compose/topic.ts#topicOf",
  ],
  law: { statement: LAWS.holds, authority: AUTHORITY, limits: LIMITS },
  histories: HISTORIES,
  reached: (plan, _observations, expected) => scenesIn(plan, expected),
  model: expectedFrom,
  driver: observed((plan) => composedOf(setupOf(plan))),
  check: (plan, observations, { claims, readings }) => {
    const seen = seenIn(observations);
    const { message } = seen;
    const speakers = speakersIn(setupOf(plan));
    const told = toldIn(message);
    const blocked = pipe(told, Arr.filter(isAboutOptions));
    const others = pipe(told, Arr.filter(Predicate.not(isAboutOptions)));
    const misleading = pipe(others, Arr.filter(isMisleading(speakers)));
    const unjustified = pipe(blocked, Arr.filter(isUnjustified(speakers)));
    const isSettled = Arr.isReadonlyArrayEmpty([...claims, ...blocked]);
    return (
      differs(COMPOSED, TOLD_EXACTLY, pipe(others, Arr.flatMap(claimsOf), inOrder), claims) ??
      differs(COMPOSED, TOLD_EXACTLY, message === "", isSettled) ??
      differs(COMPOSED, SHOWN_TRULY, misleading, []) ??
      differs(COMPOSED, KEPT_OPTIONS, unjustified, []) ??
      differs(COMPOSED, HOLDS, missedIn(readings, seen), []) ??
      pass
    );
  },
  calibrations: [
    {
      name: "says nothing about a contradiction",
      law: TOLD_EXACTLY,
      history: { constructed: "two presets that contradict each other where their files meet" },
      corrupt: (): readonly Observation[] => [
        { checkpoint: COMPOSED, value: { message: "", lint: {} } },
      ],
    },
    {
      name: "forgets the exception of a workspace",
      law: HOLDS,
      history: { constructed: "an exception of a workspace" },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: COMPOSED,
          value: { message: "", lint: { rules: { [ruleName("one")]: "error" } } },
        },
      ],
    },
  ],
});

const backwards = <Value>(
  given: Readonly<Record<string, Value>>,
): Readonly<Record<string, Value>> => pipe(Rec.toEntries(given), Arr.reverse, Rec.fromEntries);

const turned = Rec.map(({ lint, except }: WrittenPreset) => ({ lint, except: backwards(except) }));

const reversed = ({ presets, sources }: Setup): Setup => ({
  presets: backwards(turned(presets)),
  sources: pipe(
    sources,
    Arr.map(({ name, start, isDistributor, enabled, locals, except, direct }) => ({
      name,
      start,
      isDistributor,
      enabled: Arr.reverse(enabled),
      locals: backwards(turned(locals)),
      except: pipe(except, Rec.map(backwards), backwards),
      direct,
    })),
    Arr.reverse,
  ),
});

const orderedTexts = (plan: Plan): Effect.Effect<readonly string[]> => {
  const setup = setupOf(plan);
  const { presets, sources } = setup;
  return Effect.forEach(
    [setup, reversed(setup), { presets, sources: [...sources, ...sources] }],
    composedOf,
    { concurrency: "unbounded" },
  ).pipe(
    Effect.map((seen) =>
      pipe(
        seen,
        Arr.map((one) => Formatter.format(one)),
        Arr.dedupe,
      ),
    ),
  );
};

/** @hime5 vpa-presets.test.compose.one-meaning */
const ONE_MEANING = "neither the order of writing nor writing twice changes the result";

oracleProperty({
  id: "vpa-presets.compose.order",
  owns: ["src/compose/compose.ts#composeFrom", "src/compose/sources.ts#readSources"],
  law: { statement: LAWS.order, authority: AUTHORITY, limits: LIMITS },
  histories: HISTORIES,
  reached: (plan) => scenesIn(plan, expectedFrom(plan)),
  model: () => ONE,
  driver: observed(orderedTexts),
  check: (_plan, observations, expected) => {
    const texts = pipe(Arr.ensure(observedIn(observations)), Arr.map(String));
    return (
      differs(COMPOSED, ONE_MEANING, texts.length, expected, Arr.join(texts, "\nor\n")) ?? pass
    );
  },
  calibrations: [
    {
      name: "tells two results",
      law: ONE_MEANING,
      history: { constructed: "one demand on two rules" },
      corrupt: (): readonly Observation[] => [{ checkpoint: COMPOSED, value: ["one", "other"] }],
    },
  ],
});

/** @hime5 vpa-presets.test.compose.moved */
interface Moved {
  readonly name: string;
  readonly dropped: readonly string[];
  readonly rules: readonly Rule[];
  readonly except: Excepted;
  readonly local: LintValue;
}

/** @hime5 vpa-presets.test.compose.most-steps */
const MOST_STEPS = 40;

/** @hime5 vpa-presets.test.compose.settings */
const SETTINGS = "settings";

/** @hime5 vpa-presets.test.compose.for-presets */
const FOR_PRESETS = "a contradiction that only a preset can solve";

/** @hime5 vpa-presets.test.compose.no-end */
const NO_END = "no end";

/** @hime5 vpa-presets.test.compose.leads-out */
const LEADS_OUT = "doing what the errors say, one after the other, comes to an end";

/** @hime5 vpa-presets.test.compose.moving */
const MOVING = ["except", "local"];

/** @hime5 vpa-presets.test.compose.right-at-once */
const RIGHT_AT_ONCE = "what an error says to write is right at once";

const between =
  (start: string, end: string) =>
  (text: string): Option.Option<string> => {
    const [, ...rest] = Str.split(text, start);
    return pipe(
      Arr.last(rest),
      Option.map((after) => Arr.headNonEmpty(Str.split(after, end))),
    );
  };

const valueIn = (side: string): string => Arr.headNonEmpty(Str.split(side, " … "));

const voiceIn = between(" … ", "が");

const droppedFor = ({ kind, sides, lines }: Told, pasted: readonly string[]): readonly string[] => {
  const [subject = ""] = lines;
  if (Arr.contains(MOVING, kind)) {
    return pipe(
      sides,
      Arr.filter((side) => Equal.equals(voiceIn(side), voiceIn(subject))),
    );
  }
  if (kind !== "clash") {
    return [subject];
  }
  const [kept] = Arr.intersection(sides, pasted);
  if (Predicate.isUndefined(kept)) {
    return pipe(
      sides,
      Arr.filter((side) => valueIn(side) === valueIn(subject)),
    );
  }
  return pipe(
    sides,
    Arr.filter((side) => valueIn(side) !== valueIn(kept)),
  );
};

const movedBy = (told: Told, pasted: readonly string[]): Moved => {
  const { rules, lines } = told;
  const steps = Arr.join(lines, "\n");
  const except = pipe(
    between("except: ", " }\n")(`${steps}\n`),
    Option.flatMap(Schema.decodeUnknownOption(Pasted)),
    Option.getOrElse(() => ({})),
  );
  const local = pipe(
    between("definePreset(", ") }")(steps),
    Option.flatMap(Schema.decodeUnknownOption(Defined)),
    Option.match({ onNone: () => ({}), onSome: ({ parts }) => parts.lint }),
  );
  const name = pipe(
    between("し、", " に次を書く")(steps),
    Option.getOrElse(() => ""),
  );
  return { name, dropped: droppedFor(told, pasted), rules, except, local };
};

const withoutDropped =
  ({ dropped, rules }: Moved) =>
  (speaker: Speaker): LintValue => {
    const { lint, start } = speaker;
    const named = pipe(rules, Arr.map(ruleName));
    const left = (area: Area): ((rules: typeof Rules.Type) => typeof Rules.Type) =>
      Rec.filter((entry, rule) => {
        const said = saidWith(speaker, area, Formatter.format(entry));
        return !(Arr.contains(named, rule) && Arr.contains(dropped, said.side));
      });
    const located = Arr.map((glob: string) => `${start}${glob}`);
    return {
      ...lint,
      rules: left({ files: [`${start}${EVERYWHERE}`], excludeFiles: [] })(lint.rules ?? {}),
      overrides: pipe(
        lint.overrides ?? [],
        Arr.map((override) => {
          const { files, excludeFiles = [] } = override;
          const area = { files: located(files), excludeFiles: located(excludeFiles) };
          return Struct.assign(override, { rules: left(area)(override.rules) });
        }),
        Arr.filter(({ rules: kept }) => !Rec.isEmptyReadonlyRecord(kept)),
      ),
    };
  };

const joined = (one: LintValue, other: LintValue): LintValue => ({
  rules: { ...one.rules, ...other.rules },
  overrides: [...(one.overrides ?? []), ...(other.overrides ?? [])],
});

const relieved =
  (moved: Moved) =>
  (source: WrittenSource): WrittenSource => {
    const { name: by, start, locals, except, direct } = source;
    const left = withoutDropped(moved);
    const speaker = { isRepository: true, by, target: "", start };
    return {
      ...source,
      direct: left({ ...speaker, voice: directVoice(by), lint: direct }),
      locals: pipe(
        locals,
        Rec.map(({ lint, except: made }, name) => ({
          lint: left({ ...speaker, voice: partVoice(name), lint }),
          except: pipe(
            made,
            Rec.map((part, target) => {
              const voice = exceptionVoice(name, target, reasonOf(name));
              return { lint: left({ ...speaker, voice, lint: part.lint }) };
            }),
          ),
        })),
      ),
      except: pipe(
        except,
        Rec.map((reasons, target) =>
          pipe(
            reasons,
            Rec.map(({ lint }, reason) => ({
              lint: left({ ...speaker, voice: exceptionVoice(by, target, reason), lint }),
            })),
          ),
        ),
      ),
    };
  };

const written =
  ({ name, dropped, except, local }: Moved) =>
  (source: WrittenSource): WrittenSource => {
    if (source.name !== name) {
      return source;
    }
    const [, reason = "moved"] = Str.split(Arr.join(dropped, ""), /[「」]/u);
    const added = pipe(except, Rec.map(Rec.mapKeys(() => reason)));
    const { lint: before } = source.locals[PASTED] ?? { lint: {} };
    const lint = joined(before, local);
    return {
      ...source,
      locals: { ...source.locals, ...(!isBlank(lint) && { [PASTED]: { lint, except: {} } }) },
      except: Rec.union(source.except, added, (one, other) =>
        Rec.union(one, other, (part, more) => ({ lint: joined(part.lint, more.lint) })),
      ),
    };
  };

const ownSidesIn = (setup: Setup): readonly string[] =>
  pipe(
    speakersIn(setup),
    Arr.filter(({ isRepository }) => isRepository),
    Arr.flatMap((speaker) =>
      pipe(
        RULES,
        Arr.flatMap((rule) => saidOn(rule)(speaker)),
      ),
    ),
    sidesOf,
  );

/** @hime5 vpa-presets.test.compose.walk */
interface Walk {
  readonly setup: Setup;
  readonly pasted: readonly string[];
  readonly complaints: readonly string[];
  readonly steps: number;
  readonly end: Option.Option<string>;
}

const isAboutOne =
  (sides: readonly string[]) =>
  (one: Told): boolean =>
    !isAboutOptions(one) && Arr.isArrayNonEmpty(Arr.intersection(one.lines, sides));

const wishIn = (side: string): string => {
  const [, area = ""] = Str.split(side, "が");
  return `${valueIn(side)}${area}`;
};

const lossesIn = (
  { kind }: Told,
  dropped: readonly string[],
  after: readonly string[],
): readonly string[] => {
  const wishes = pipe(after, Arr.map(wishIn));
  return pipe(
    dropped,
    Arr.map(wishIn),
    Arr.difference(wishes),
    Arr.filter(() => Arr.contains(MOVING, kind)),
    Arr.map((wish) => `${kind} loses ${wish}`),
  );
};

const changesIn = (told: Told, before: Setup, after: Setup): readonly string[] => {
  if (told.kind !== "idle") {
    return [];
  }
  const speakers = speakersIn(before);
  const isStanding = ({ rule, path }: Reading): boolean => {
    const sides = sidesOf(standing(cellAt(speakers, rule)(path).own));
    return Arr.isArrayNonEmpty(Arr.intersection(sides, told.lines));
  };
  const left = pipe(speakersIn(after), readingsFor);
  return pipe(
    readingsFor(speakers),
    Arr.difference(left),
    Arr.filter(isStanding),
    Arr.map(({ rule, path, value }) => `idle changes ${rule} on ${path}: ${value}`),
  );
};

const askedBy = (side: string): string => Arr.headNonEmpty(Str.split(side, "が"));

const isRepetition = ({ kind, lines }: Told, own: readonly string[]): boolean => {
  const others = pipe(Arr.difference(own, lines), Arr.map(askedBy));
  return kind === "idle" && Arr.contains(others, askedBy(Arr.join(lines, "\n")));
};

const complaintsIn = (told: readonly Told[], { pasted, setup }: Walk): readonly string[] =>
  pipe(
    told,
    Arr.filter((one) => {
      const others = pipe(droppedFor(one, pasted), Arr.difference(pasted));
      return one.kind !== "clash" && Arr.isReadonlyArrayEmpty(others);
    }),
    Arr.filter((one) => !isRepetition(one, ownSidesIn(setup))),
    Arr.map(({ kind, lines }) => `${kind}: ${Arr.join(lines, "\n")}`),
  );

const setupAfter = ({ presets, sources }: Setup, moved: Moved): Setup => ({
  presets,
  sources: pipe(sources, Arr.map(relieved(moved)), Arr.map(written(moved))),
});

const lostIn = (message: string): readonly string[] =>
  pipe(
    toldIn(message),
    Arr.filter(({ kind }) => kind !== "clash" && kind !== "options"),
    Arr.map(({ kind, lines }) => `lost at ${kind}: ${Arr.join(lines, " ")}`),
  );

const movedOn = (walk: Walk, told: Told): Walk => {
  const moved = movedBy(told, walk.pasted);
  const setup = setupAfter(walk.setup, moved);
  const after = ownSidesIn(setup);
  return {
    setup,
    pasted: [...walk.pasted, ...Arr.difference(after, ownSidesIn(walk.setup))],
    complaints: [
      ...walk.complaints,
      ...lossesIn(told, moved.dropped, after),
      ...changesIn(told, walk.setup, setup),
    ],
    steps: Num.increment(walk.steps),
    end: Option.none(),
  };
};

const steppedWith = (walk: Walk, message: string): Walk => {
  const own = ownSidesIn(walk.setup);
  const told = pipe(toldIn(message), Arr.filter(isAboutOne(own)));
  const complaints = [...walk.complaints, ...complaintsIn(told, walk)];
  const [first] = told;
  if (Predicate.isUndefined(first)) {
    const [end = SETTINGS] = Arr.liftPredicate(() => message !== "")(FOR_PRESETS);
    return { ...walk, complaints: [...complaints, ...lostIn(message)], end: Option.some(end) };
  }
  return movedOn({ ...walk, complaints }, first);
};

const walked = (plan: Plan): Effect.Effect<typeof Walked.Type> =>
  Effect.gen(function* follow() {
    const start = { pasted: [], complaints: [], steps: 0, end: Option.none() };
    let walk: Walk = { setup: setupOf(plan), ...start };
    let seen: SeenValue = { message: NO_END, lint: {} };
    while (Option.isNone(walk.end) && walk.steps < MOST_STEPS) {
      seen = yield* composedOf(walk.setup);
      walk = steppedWith(walk, seen.message);
    }
    const missed = missedIn(readingsFor(speakersIn(walk.setup)), seen);
    const end = Option.getOrElse(walk.end, () => NO_END);
    return { end, complaints: [...walk.complaints], missed: [...missed] };
  });

oracleProperty({
  id: "vpa-presets.compose.followed",
  owns: [
    "src/compose/problem.ts#problemOf",
    "src/compose/decide.ts#verdictIn",
    "src/compose/topic.ts#topicOf",
  ],
  law: { statement: LAWS.followed, authority: AUTHORITY, limits: WALK_LIMITS },
  histories: HISTORIES,
  reached: (plan) => scenesIn(plan, expectedFrom(plan)),
  model: () => [SETTINGS, FOR_PRESETS],
  driver: observed(walked),
  check: (_plan, observations, ends) => {
    const { end, complaints, missed } = pipe(
      Option.liftPredicate(observedIn(observations), Schema.is(Walked)),
      Option.getOrElse(() => ({
        end: String(observedIn(observations)),
        complaints: [],
        missed: [],
      })),
    );
    return (
      differs(COMPOSED, LEADS_OUT, Arr.contains(ends, end), true, end) ??
      differs(COMPOSED, RIGHT_AT_ONCE, complaints, []) ??
      differs(COMPOSED, HOLDS, missed, []) ??
      pass
    );
  },
  calibrations: [
    {
      name: "never comes to an end",
      law: LEADS_OUT,
      history: { constructed: "an exception that names one of two presets" },
      corrupt: (): readonly Observation[] => [
        { checkpoint: COMPOSED, value: { end: NO_END, complaints: [], missed: [] } },
      ],
    },
    {
      name: "complains about what it said",
      law: RIGHT_AT_ONCE,
      history: { constructed: "an exception that names one of two presets" },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: COMPOSED,
          value: { end: SETTINGS, complaints: ["refused"], missed: [] },
        },
      ],
    },
  ],
});
