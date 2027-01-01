import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";

import { overridesIn, ruleEntries } from "./entries.ts";
import type { WrittenEntry, WrittenOverride } from "./entries.ts";
import type { Layer } from "./layers.ts";
import { placeText } from "./misfit.ts";
import type { Misfit } from "./misfit.ts";

/**
 * @hime5 vpa-lintframe.lost-offs.contested-off
 * @internal
 */
export interface ContestedOff {
  readonly off: WrittenEntry;
  readonly overrides: readonly WrittenOverride[];
}

const beats =
  (off: WrittenEntry) =>
  ({ layer, rules }: WrittenOverride): boolean =>
    layer < off.layer &&
    pipe(
      Rec.get(rules, off.id),
      Option.exists((entry) => entry !== "off"),
    );

const lastOfEachId = (entries: readonly WrittenEntry[]): readonly WrittenEntry[] =>
  pipe(
    entries,
    Arr.groupBy(({ id }) => id),
    Rec.values,
    Arr.map(Arr.lastNonEmpty),
  );

/** @internal */
export const contestedOffs = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
): readonly ContestedOff[] => {
  const overrides = overridesIn(layers);
  return pipe(
    lastOfEachId(ruleEntries(layers)),
    Arr.filter(({ entry }) => entry === "off"),
    Arr.map((off) => ({
      off,
      overrides: pipe(
        overrides,
        Arr.filter(({ rules }) => Rec.has(rules, off.id)),
      ),
    })),
    Arr.filter(({ off, overrides: about }) => pipe(about, Arr.some(beats(off)))),
  );
};

/** @internal */
export const lostOff =
  (targets: readonly string[]) =>
  ({ off, overrides }: ContestedOff): readonly Misfit[] => {
    const covering = pipe(
      overrides,
      Arr.map((override) => ({ override, covers: selects(override.files) })),
    );
    const winners = pipe(
      targets,
      Arr.map((path) =>
        pipe(
          covering,
          Arr.findLast(({ covers }) => covers(path)),
        ),
      ),
      Arr.getSomes,
      Arr.map(({ override }) => override),
      Arr.filter(beats(off)),
    );
    return pipe(
      Arr.fromIterable(new Set(winners)),
      Arr.map(({ at, files }) => ({
        at: off.at,
        told: `off は効いていない。${placeText(at)} が ${Arr.join(files, ", ")} で有効にしている。overrides に同じ files で off を書く`,
      })),
    );
  };
