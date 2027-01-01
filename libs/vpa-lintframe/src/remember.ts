import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import type { RulesFor } from "./active.ts";
import type { Found } from "./file-check.ts";
import type { Planned } from "./group.ts";
import type { RuleSet } from "./rule-set.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/**
 * @hime5 vpa-lintframe.remember.memory
 * @internal
 */
export interface Memory {
  readonly findings: Option.Option<readonly Finding[]>;
  readonly reads: Option.Option<readonly string[]>;
}

/** @internal */
export interface Target<Rule> {
  readonly path: string;
  readonly ruleSet: RuleSet<Rule>;
  readonly memory: Option.Option<Memory>;
}

interface Checking<Rule, Failure, Services> {
  readonly targets: readonly Target<Rule>[];
  readonly lint: (planned: readonly Planned<Rule>[]) => Effect.Effect<Found, Failure, Services>;
}

/**
 * @hime5 vpa-lintframe.remember.checked
 * @internal
 */
export interface Checked {
  readonly findings: readonly Finding[];
  readonly learned: ReadonlyMap<string, Memory>;
}

/** @hime5 vpa-lintframe.remember.origin */
type Origin = "reading-others" | "new" | "partly-linted" | "unknown";

/** @hime5 vpa-lintframe.remember.sorted */
type Sorted = ReadonlyMap<Origin, readonly Finding[]>;

/** @hime5 vpa-lintframe.remember.passes */
interface Passes {
  readonly first: Found;
  readonly second: Found;
  readonly sorted: Sorted;
  readonly again: ReadonlySet<string>;
}

/** @hime5 vpa-lintframe.remember.lint-whole */
const LINT_WHOLE: Memory = { findings: Option.none(), reads: Option.none() };

/** @hime5 vpa-lintframe.remember.none-left */
const NONE_LEFT = { rules: [], written: "" };

const rememberedOf = ({ memory }: Target<unknown>): Option.Option<readonly Finding[]> =>
  pipe(
    memory,
    Option.flatMap(({ findings }) => findings),
  );

const isRemembered = (target: Target<unknown>): boolean => Option.isSome(rememberedOf(target));

const rulesLeft = <Rule>(target: Target<Rule>): RulesFor<Rule> => {
  const { memory, ruleSet } = target;
  if (!isRemembered(target)) {
    return ruleSet.whole;
  }
  if (Option.exists(memory, ({ reads }) => Option.isSome(reads))) {
    return NONE_LEFT;
  }
  return ruleSet.readingOthers;
};

/** @internal */
export const isLeftToLint = (target: Target<unknown>): boolean =>
  Arr.isReadonlyArrayNonEmpty(rulesLeft(target).rules);

const plannedWith =
  (path: string) =>
  <Rule>({ rules, written }: RulesFor<Rule>): Planned<Rule> => ({ path, rules, written });

const wholePlan = <Rule>({ path, ruleSet }: Target<Rule>): Planned<Rule> =>
  plannedWith(path)(ruleSet.whole);

const firstPlan = <Rule>(target: Target<Rule>): Planned<Rule> =>
  plannedWith(target.path)(rulesLeft(target));

const idsReadingOthers = (targets: readonly Target<unknown>[]): ReadonlySet<string> => {
  const ruleSets = new Set(
    pipe(
      targets,
      Arr.map(({ ruleSet }) => ruleSet),
    ),
  );
  return new Set(
    pipe(
      Arr.fromIterable(ruleSets),
      Arr.flatMap(({ readingOthers }) => readingOthers.rules),
      Arr.map(({ id }) => id),
    ),
  );
};

const originIn = (
  targets: readonly Target<unknown>[],
  readingOthers: ReadonlySet<string>,
): ((finding: Finding) => Origin) => {
  const byPath = new Map(
    pipe(
      targets,
      Arr.map((target) => [target.path, target]),
    ),
  );
  return ({ file, rule }) => {
    if (readingOthers.has(rule)) {
      return "reading-others";
    }
    const target = Option.fromUndefinedOr(byPath.get(file));
    if (Option.exists(target, Predicate.not(isRemembered))) {
      return "new";
    }
    if (Option.exists(target, isLeftToLint)) {
      return "partly-linted";
    }
    return "unknown";
  };
};

const pathsOf = (findings: readonly Finding[]): ReadonlySet<string> =>
  new Set(
    pipe(
      findings,
      Arr.map(({ file }) => file),
    ),
  );

const foundAs = (sorted: Sorted, origin: Origin): readonly Finding[] => sorted.get(origin) ?? [];

const byFile = (findings: readonly Finding[]): ((path: string) => readonly Finding[]) => {
  const found = Map.groupBy(findings, ({ file }) => file);
  return (path) => found.get(path) ?? [];
};

const completeIn = ({ findings, reads }: Found): ((path: string) => Option.Option<Memory>) => {
  const foundOn = byFile(findings);
  return (path) =>
    pipe(
      Option.fromUndefinedOr(reads.get(path)),
      Option.map((read) => ({ findings: Option.some(foundOn(path)), reads: Option.some(read) })),
    );
};

const incompleteOf = (target: Target<unknown>, found: readonly Finding[]): Memory => {
  const { ids, readingOthers } = target.ruleSet;
  const isOwn = ({ rule }: Finding): boolean => !ids.has(rule);
  if (Arr.isReadonlyArrayNonEmpty(readingOthers.rules) && pipe(found, Arr.some(isOwn))) {
    return LINT_WHOLE;
  }
  return { findings: Option.some(found), reads: Option.none() };
};

const learnedFrom = (
  targets: readonly Target<unknown>[],
  { first, second, sorted, again }: Passes,
): ReadonlyMap<string, Memory> => {
  if (sorted.has("unknown")) {
    return new Map();
  }
  const completeAtFirst = completeIn(first);
  const completeAgain = completeIn(second);
  const foundNew = byFile(foundAs(sorted, "new"));
  const memoryOf = (target: Target<unknown>): Option.Option<Memory> => {
    const { path } = target;
    if (again.has(path)) {
      return Option.orElseSome(completeAgain(path), () => LINT_WHOLE);
    }
    if (isRemembered(target)) {
      return Option.none();
    }
    return pipe(
      completeAtFirst(path),
      Option.orElse(() =>
        pipe(
          Option.liftPredicate(target, ({ memory }) => Option.isNone(memory)),
          Option.map(() => incompleteOf(target, foundNew(path))),
        ),
      ),
    );
  };
  return new Map(
    pipe(
      targets,
      Arr.map((target) =>
        pipe(
          memoryOf(target),
          Option.map((memory) => [target.path, memory] as const),
        ),
      ),
      Arr.getSomes,
    ),
  );
};

/** @internal */
export const checkRemembering = <Rule, Failure, Services>({
  targets,
  lint,
}: Checking<Rule, Failure, Services>): Effect.Effect<Checked, Failure, Services> =>
  Effect.gen(function* remembering() {
    const readingOthers = idsReadingOthers(targets);
    const first = yield* lint(pipe(targets, Arr.map(firstPlan)));
    const sorted = Map.groupBy(first.findings, originIn(targets, readingOthers));
    const again = pathsOf(foundAs(sorted, "partly-linted"));
    const isAgain = ({ path }: Target<Rule>): boolean => again.has(path);
    const second = yield* lint(pipe(targets, Arr.filter(isAgain), Arr.map(wholePlan)));
    const findings = [
      ...pipe(
        targets,
        Arr.filter(Predicate.not(isAgain)),
        Arr.map(rememberedOf),
        Arr.getSomes,
        Arr.flatten,
      ),
      ...foundAs(sorted, "reading-others"),
      ...foundAs(sorted, "new"),
      ...foundAs(sorted, "unknown"),
      ...pipe(
        second.findings,
        Arr.filter(({ rule }) => !readingOthers.has(rule)),
      ),
    ];
    return { findings, learned: learnedFrom(targets, { first, second, sorted, again }) };
  });
