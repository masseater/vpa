import { Array as Arr, Equal, Option, Predicate, Record as Rec, pipe } from "effect";

import { isDirect, relaxes } from "./speaker.ts";
import type { Speaker } from "./speaker.ts";
import type { Line, Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.kind */
export type Kind = "refused" | "except" | "local" | "idle";

/** @hime5 vpa-presets.compose.verdict */
export interface Verdict {
  readonly kind: Kind;
  readonly by: Speaker;
  readonly lines: readonly Line[];
  readonly against: readonly Line[];
  readonly exceptions: Readonly<Record<string, readonly Line[]>>;
}

/** @hime5 vpa-presets.compose.cell */
export interface Cell {
  readonly example: string;
  readonly covering: readonly Line[];
  readonly own: readonly Line[];
  readonly presets: readonly Line[];
}

/** @hime5 vpa-presets.compose.switched-off */
const SWITCHED_OFF: readonly unknown[] = ["allow", "off", "warn", false];

/** @hime5 vpa-presets.compose.lowest-error-level */
const LOWEST_ERROR_LEVEL = 2;

/** @hime5 vpa-presets.compose.switching-fields */
const SWITCHING_FIELDS = ["categories", "rules"];

/** @hime5 vpa-presets.compose.negotiable-fields */
const NEGOTIABLE_FIELDS = ["bannedDependencies", "ignoreDependencies", "rules"];

const isAmong = ({ path }: Topic, fields: readonly string[]): boolean =>
  Arr.isArrayNonEmpty(Arr.intersection(path, fields));

const isSwitchedOff = ({ value }: Line): boolean => {
  const [level] = Arr.ensure(value);
  return (
    Arr.contains(SWITCHED_OFF, level) || (Predicate.isNumber(level) && level < LOWEST_ERROR_LEVEL)
  );
};

const isOther =
  (one: Line) =>
  (other: Line): boolean =>
    !Equal.equals(one.value, other.value);

export const latestIn = (lines: readonly Line[]): readonly Line[] => {
  const latest = new Map<Speaker, Line>();
  for (const line of lines) {
    latest.set(line.by, line);
  }
  return [...latest.values()];
};

export const standingIn = (lines: readonly Line[]): readonly Line[] => {
  const isBeaten = (one: Line): boolean =>
    pipe(
      lines,
      Arr.filter(isOther(one)),
      Arr.some((other) => one.isWeak || relaxes(other.by, one.by)),
    );
  return pipe(lines, Arr.filter(Predicate.not(isBeaten)));
};

const isUnnamedIn =
  (line: Line) =>
  ({ own, presets }: Cell): boolean => {
    const standing = standingIn([...presets, ...own]);
    const asked = pipe(
      standing,
      Arr.filter(({ by }) => !by.isRepository),
    );
    return Arr.contains(standing, line) && pipe(asked, Arr.some(isOther(line)));
  };

const isNewIn =
  (line: Line) =>
  ({ covering, own, presets }: Cell): boolean => {
    const relaxed = pipe(
      own,
      Arr.filter(({ by }) => relaxes(line.by, by)),
    );
    const under = pipe(
      covering,
      Arr.filter((one) => Equal.equals(one.by, line.by) && !Equal.equals(one, line)),
      Arr.last,
      Option.match({ onNone: () => [...presets, ...relaxed], onSome: Arr.of }),
    );
    return Arr.isReadonlyArrayEmpty(under) || pipe(under, Arr.some(isOther(line)));
  };

const exceptionsOf = (
  together: readonly Line[],
  against: readonly Line[],
  metBy: (line: Line) => readonly Cell[],
): Verdict["exceptions"] => {
  const beaten = pipe(
    together,
    Arr.flatMap((line) =>
      pipe(
        metBy(line),
        Arr.flatMap(({ own }) => own),
        Arr.filter((other) => relaxes(line.by, other.by) && isOther(line)(other)),
      ),
    ),
  );
  const fresh = pipe(
    together,
    Arr.filter((line) =>
      pipe(
        metBy(line),
        Arr.some((cell) => isNewIn(line)({ ...cell, own: [] })),
      ),
    ),
  );
  return {
    ...Rec.fromIterableWith(beaten, ({ by }) => [by.name, together]),
    ...Rec.fromIterableWith(against, ({ by }) => [by.name, fresh]),
  };
};

export const verdictIn = (
  topic: Topic,
  cells: readonly Cell[],
): ((line: Line) => Option.Option<Verdict>) => {
  const metBy = (line: Line): readonly Cell[] =>
    pipe(
      cells,
      Arr.filter(({ own }) => Arr.contains(own, line)),
    );
  const differingFrom = (line: Line): readonly Line[] =>
    pipe(
      metBy(line),
      Arr.flatMap(({ presets }) => presets),
      Arr.filter(isOther(line)),
    );
  return (line) => {
    const { by } = line;
    const met = metBy(line);
    const together = pipe(
      topic.lines,
      Arr.filter((one) => Equal.equals(one.by, by)),
    );
    const against = pipe(
      together,
      Arr.flatMap(differingFrom),
      Arr.filter(({ isWeak }) => !isWeak),
    );
    const isLoosening = topic.isRuled && isAmong(topic, SWITCHING_FIELDS) && isSwitchedOff(line);
    const isFixed = Arr.isArrayNonEmpty(against) && !isAmong(topic, NEGOTIABLE_FIELDS);
    const isMisplaced = (topic.isRuled && isDirect(by)) || pipe(met, Arr.some(isUnnamedIn(line)));
    const verdicts: readonly (readonly [boolean, Kind, readonly Line[], readonly Line[]])[] = [
      [!pipe(met, Arr.some(isNewIn(line))), "idle", [line], []],
      [isLoosening || isFixed, "refused", [line], differingFrom(line)],
      [isMisplaced && Arr.isArrayNonEmpty(against), "except", together, against],
      [isMisplaced, "local", together, []],
    ];
    return pipe(
      verdicts,
      Arr.findFirst(([isSo]) => isSo),
      Option.map(([, kind, lines, sides]) => ({
        kind,
        by,
        lines,
        against: sides,
        exceptions: exceptionsOf(lines, sides, metBy),
      })),
    );
  };
};
