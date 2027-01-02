import { selects } from "@r_masseater/quinvaro/glob";
import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import type { Misfit } from "#/misfit/index.ts";
import { lineOf } from "#/misfit/index.ts";
import type { Layer } from "#/settings/index.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

import { idleGlobs } from "./idle-globs.ts";
import { contestedEntries, lostEntry } from "./lost-entries.ts";
import { contestedOffs, lostOff } from "./lost-offs.ts";

/** @internal */
export interface Selected<Rule, Own> {
  readonly layers: Arr.NonEmptyReadonlyArray<Layer<Rule, Own>>;
  readonly files: readonly string[];
}

/** @hime5 vpa-lintframe.idle.no-files */
const NO_FILES = "files が空で、どのファイルにも当たらない";

const idleOverrides =
  (targets: readonly string[]) =>
  <Rule, Own>({ overrides }: Layer<Rule, Own>): readonly Misfit[] =>
    pipe(
      overrides,
      Arr.flatMap(({ files }, index) => {
        const at = ["overrides", index, "files"];
        if (Arr.isReadonlyArrayEmpty(files)) {
          return [{ at, told: NO_FILES }];
        }
        return idleGlobs(targets)({ at, globs: files, together: files });
      }),
    );

/** @internal */
export const idleIn =
  <Rule, Own>({ layers, files }: Selected<Rule, Own>) =>
  (listed: readonly string[]): readonly Misfit[] => {
    const outermost = Arr.lastNonEmpty(layers);
    const ignores = pipe(
      layers,
      Arr.flatMap((layer) => layer.ignores),
    );
    const isIgnored = selects(ignores);
    const selected = pipe(listed, Arr.filter(selects(files)));
    const targets = pipe(
      selected,
      Arr.filter((path) => !isIgnored(path)),
    );
    return [
      ...pipe(contestedOffs(layers), Arr.flatMap(lostOff(targets))),
      ...pipe(contestedEntries(layers), Arr.flatMap(lostEntry(targets))),
      ...idleGlobs(selected)({ at: ["ignores"], globs: outermost.ignores, together: ignores }),
      ...idleOverrides(targets)(outermost),
    ];
  };

const canBeIdle = <Rule, Own>({ layers }: Selected<Rule, Own>): boolean => {
  const { ignores, overrides } = Arr.lastNonEmpty(layers);
  const judged: readonly unknown[] = [
    ...ignores,
    ...overrides,
    ...contestedOffs(layers),
    ...contestedEntries(layers),
  ];
  return Arr.isReadonlyArrayNonEmpty(judged);
};

/** @internal */
export const refuseIdle = <Rule, Own>(
  selected: Selected<Rule, Own>,
  listed: Effect.Effect<readonly string[], ToolError, ToolServices>,
): Effect.Effect<void, ToolError, ToolServices> => {
  if (!canBeIdle(selected)) {
    return Effect.void;
  }
  return listed.pipe(
    Effect.map(idleIn(selected)),
    Effect.flatMap(
      Arr.match({
        onEmpty: () => Effect.void,
        onNonEmpty: (idle) => {
          const lines = pipe(idle, Arr.map(lineOf));
          return Effect.fail(checksFailed("効いていない設定がある", lines));
        },
      }),
    ),
  );
};
