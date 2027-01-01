import { Array as Arr, Equal, Option, Predicate, pipe } from "effect";

import { isDirect, relaxes } from "./speaker.ts";
import type { Speaker } from "./speaker.ts";
import type { Line, Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.kind */
export type Kind = "refused" | "local" | "idle";

/** @hime5 vpa-presets.compose.verdict */
export interface Verdict {
  readonly kind: Kind;
  readonly by: Speaker;
  readonly lines: readonly Line[];
  readonly against: readonly Line[];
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

const isSwitching = ({ path }: Topic): boolean =>
  Arr.isArrayNonEmpty(Arr.intersection(path, SWITCHING_FIELDS));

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

const isNewIn =
  (line: Line) =>
  ({ covering, presets }: Cell): boolean => {
    const under = pipe(
      covering,
      Arr.filter((one) => Equal.equals(one.by, line.by) && !Equal.equals(one, line)),
      Arr.last,
      Option.match({ onNone: () => presets, onSome: Arr.of }),
    );
    return Arr.isReadonlyArrayEmpty(under) || pipe(under, Arr.some(isOther(line)));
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
    const against = differingFrom(line);
    const isAgainstPresets = pipe(
      against,
      Arr.some(({ isWeak }) => !isWeak),
    );
    const isLoosening = topic.isRuled && isSwitching(topic) && isSwitchedOff(line);
    const together = pipe(
      topic.lines,
      Arr.filter((one) => Equal.equals(one.by, by)),
    );
    const verdicts: readonly (readonly [boolean, Verdict])[] = [
      [
        !pipe(metBy(line), Arr.some(isNewIn(line))),
        { kind: "idle", by, lines: [line], against: [] },
      ],
      [isLoosening || isAgainstPresets, { kind: "refused", by, lines: [line], against }],
      [topic.isRuled && isDirect(by), { kind: "local", by, lines: together, against: [] }],
    ];
    return pipe(
      verdicts,
      Arr.findFirst(([isSo]) => isSo),
      Option.map(([, verdict]) => verdict),
    );
  };
};
