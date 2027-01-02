import {
  Array as Arr,
  Equal,
  Option,
  Order as Ord,
  Predicate,
  Result,
  Struct,
  identity,
  pipe,
} from "effect";

import { isEverywhere, overlapFinder } from "#/compose/overlapping-globs/index.ts";
import type { Overlap } from "#/compose/overlapping-globs/index.ts";

import { latestIn, standingIn, verdictIn } from "./decide.ts";
import type { Cell, Kind } from "./decide.ts";
import { SHARED_FIELD } from "./fields.ts";
import { clash, leaking, problemOf, unwritable } from "./problem.ts";
import type { Problem } from "./problem.ts";
import { isHeardIn } from "./speaker.ts";
import { writtenAmong } from "./topic.ts";
import type { Line, Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.lowest-level */
const LOWEST_LEVEL = 0;

/** @hime5 vpa-presets.compose.turned-off */
const TURNED_OFF: readonly unknown[] = ["allow", "off", LOWEST_LEVEL];

const byRank = Arr.sortBy(
  Ord.mapInput(Ord.Boolean, ({ isWeak }: Line) => !isWeak),
  Ord.mapInput(Ord.Boolean, ({ by }: Line) => by.isRepository),
  Ord.mapInput(Ord.Boolean, ({ by }: Line) => by.target !== ""),
);

const isOwn = ({ by }: Line): boolean => by.isRepository;

const cellIn =
  (lines: readonly Line[]) =>
  ({ covering, example }: Overlap): Cell => {
    const met = pipe(
      lines,
      Arr.filter((_line, index) => Arr.contains(covering, index)),
    );
    const [own, presets] = pipe(
      latestIn(met),
      Arr.partition(Result.liftPredicate(isOwn, identity)),
    );
    return { example, covering: met, own, presets: standingIn(presets) };
  };

const clashesIn = (
  topic: Topic,
  cells: readonly Cell[],
  side: "own" | "presets",
): readonly Problem[] => {
  const isForAllFiles = pipe(
    topic.lines,
    Arr.every(({ area }) => isEverywhere(area)),
  );
  return pipe(
    cells,
    Arr.map((cell) => ({ example: cell.example, sides: standingIn(cell[side]) })),
    Arr.filter(({ sides }) => {
      const [, ...values] = pipe(sides, Arr.map(Struct.get("value")), Arr.dedupe);
      return Arr.isArrayNonEmpty(values);
    }),
    Arr.dedupeWith((one, other) => Equal.equals(one.sides, other.sides)),
    Arr.map(({ sides, example }) =>
      clash(topic, sides, Arr.liftPredicate(() => !isForAllFiles)(example)),
    ),
  );
};

const leaksIn = (topic: Topic): readonly Problem[] => {
  const isKnownAtRoot = ({ value }: Line): boolean =>
    pipe(
      topic.lines,
      Arr.some((other) => other.by.directory === "" && Equal.equals(other.value, value)),
    );
  return pipe(
    topic.lines,
    Arr.filter(() => !Arr.contains(topic.path, SHARED_FIELD)),
    Arr.filter(({ by, area }) => by.directory !== "" && isEverywhere(area)),
    Arr.filter(Predicate.not(isKnownAtRoot)),
    Arr.map((line) => leaking(topic, line)),
  );
};

const isKeepingOptions =
  (written: readonly Line[]) =>
  ({ covering }: Cell): boolean => {
    const values = pipe(Arr.intersection(covering, written), Arr.map(Struct.get("value")));
    const isBare = pipe(
      Arr.last(values),
      Option.exists((value) => !Arr.contains(TURNED_OFF, value) && !Arr.isArray(value)),
    );
    return isBare && pipe(values, Arr.some(Arr.isArray));
  };

const settledWith =
  (overlapsOf: ReturnType<typeof overlapFinder>) =>
  (topic: Topic): Result.Result<readonly unknown[], readonly Problem[]> => {
    const lines = pipe(topic.lines, Arr.filter(isHeardIn(topic.lines)), byRank);
    const overlaps = pipe(lines, Arr.map(Struct.get("area")), overlapsOf);
    if (Option.isNone(overlaps)) {
      return Result.fail([unwritable(topic, "は、files の組み合わせが多すぎる", "`*` を減らす")]);
    }
    const cells = pipe(overlaps.value, Arr.map(cellIn(lines)));
    const written = writtenAmong(lines);
    const verdicts = pipe(
      topic.lines,
      Arr.filter(isOwn),
      Arr.map(verdictIn(topic, cells)),
      Arr.getSomes,
    );
    const told = (...kinds: readonly Kind[]): readonly Problem[] =>
      pipe(
        verdicts,
        Arr.filter(({ kind }) => Arr.contains(kinds, kind)),
        Arr.map(problemOf(topic)),
      );
    const steps = [
      told("refused"),
      clashesIn(topic, cells, "presets"),
      clashesIn(topic, cells, "own"),
      told("idle"),
      leaksIn(topic),
      told("local"),
      pipe(
        Arr.findFirst(cells, isKeepingOptions(written)),
        Option.map(() => unwritable(topic, "は、オプションを消せない", "オプションも書く")),
        Option.toArray,
      ),
    ];
    return pipe(
      steps,
      Arr.findFirst(Arr.isReadonlyArrayNonEmpty),
      Option.match({
        onNone: () => Result.succeed(topic.partsFrom(written)),
        onSome: (problems) => Result.fail(problems),
      }),
    );
  };

export const settling = (
  topics: readonly Topic[],
): readonly Result.Result<readonly unknown[], readonly Problem[]>[] => {
  const overlapsOf = overlapFinder();
  return pipe(topics, Arr.map(settledWith(overlapsOf)));
};
