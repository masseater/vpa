import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import { placeText } from "#/misfit/index.ts";
import type { Misfit } from "#/misfit/index.ts";
import { overridesIn, ruleEntries } from "#/settings/index.ts";
import type { Layer, WrittenEntry, WrittenOverride } from "#/settings/index.ts";

/**
 * @hime5 vpa-lintframe.lost-entries.contested-entry
 * @internal
 */
export interface ContestedEntry {
  readonly written: WrittenEntry;
  readonly overrides: readonly WrittenOverride[];
}

const saidIn =
  (id: string) =>
  ({ rules }: WrittenOverride): WrittenEntry["entry"] =>
    rules[id] ?? "error";

/** @internal */
export const contestedEntries = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
): readonly ContestedEntry[] => {
  const overrides = overridesIn(layers);
  const isOutermost = ({ layer }: WrittenEntry): boolean =>
    pipe(
      Arr.get(layers, layer),
      Option.exists(({ at }) => Arr.isReadonlyArrayEmpty(at)),
    );
  return pipe(
    ruleEntries(layers),
    Arr.filter(isOutermost),
    Arr.filter(({ entry }) => entry !== "off"),
    Arr.map((written) => ({
      written,
      overrides: pipe(
        overrides,
        Arr.filter(({ rules }) => Rec.has(rules, written.id)),
      ),
    })),
    Arr.filter(({ written, overrides: about }) =>
      pipe(
        about,
        Arr.some(({ layer }) => layer < written.layer),
      ),
    ),
  );
};

const hidesFrom =
  ({ id, entry }: WrittenEntry) =>
  (covering: readonly WrittenOverride[]): Option.Option<WrittenOverride> => {
    const saidBy = saidIn(id);
    const turnedOff = pipe(
      Arr.last(covering),
      Option.filter((override) => saidBy(override) === "off"),
    );
    if (Predicate.isString(entry)) {
      return turnedOff;
    }
    return pipe(
      turnedOff,
      Option.orElse(() =>
        pipe(
          covering,
          Arr.findLast((override) => !Predicate.isString(saidBy(override))),
        ),
      ),
    );
  };

/** @internal */
export const lostEntry =
  (targets: readonly string[]) =>
  ({ written, overrides }: ContestedEntry): readonly Misfit[] => {
    const covering = pipe(
      overrides,
      Arr.map((override) => ({ override, covers: selects(override.files) })),
    );
    const hiding = pipe(
      targets,
      Arr.map((path) =>
        pipe(
          covering,
          Arr.filter(({ covers }) => covers(path)),
          Arr.map(({ override }) => override),
          hidesFrom(written),
        ),
      ),
      Option.all,
    );
    return pipe(
      hiding,
      Option.map((hidden) => Arr.fromIterable(new Set(hidden))),
      Option.filter(Arr.some(({ layer }) => layer < written.layer)),
      Option.toArray,
      Arr.flatten,
      Arr.map(({ at, files }) => ({
        at: written.at,
        told: `どのファイルにも効いていない。${placeText(at)} が ${Arr.join(files, ", ")} で上書きしている。overrides に同じ files で書く`,
      })),
    );
  };
