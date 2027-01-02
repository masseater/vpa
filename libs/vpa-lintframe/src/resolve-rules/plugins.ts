import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Predicate, Record as Rec, pipe } from "effect";

import { loadNativePlugin } from "#/addon/index.ts";
import type { NativeRule } from "#/addon/index.ts";
import { loadLanguagesOf } from "#/languages/index.ts";
import type { Place } from "#/misfit/index.ts";
import { placeText } from "#/misfit/index.ts";
import type { Layer, NativePlugin, Plugin } from "#/settings/index.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

import { rulesIn } from "./active.ts";
import type { Plugins } from "./active.ts";

interface WrittenPlugin<Rule> {
  readonly name: string;
  readonly plugin: Plugin<Rule> | NativePlugin;
  readonly at: Place;
}

const isNativePlugin = Predicate.compose(
  Predicate.hasProperty("native"),
  (plugin): plugin is NativePlugin => Predicate.isString(plugin.native),
);

const isSame = (one: unknown, other: unknown): boolean =>
  one === other || (isNativePlugin(one) && isNativePlugin(other) && one.native === other.native);

const writtenIn = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
): readonly WrittenPlugin<Rule>[] =>
  pipe(
    layers,
    Arr.flatMap(({ at, plugins }) =>
      pipe(
        Rec.toEntries(plugins),
        Arr.map(([name, plugin]) => ({ name, plugin, at: [...at, "plugins", name] })),
      ),
    ),
  );

const isClash = (written: Arr.NonEmptyReadonlyArray<WrittenPlugin<unknown>>): boolean => {
  const { plugin } = Arr.headNonEmpty(written);
  return pipe(
    written,
    Arr.some((other) => !isSame(plugin, other.plugin)),
  );
};

const clashText = (written: Arr.NonEmptyReadonlyArray<WrittenPlugin<unknown>>): string => {
  const { name } = Arr.headNonEmpty(written);
  const places = pipe(
    written,
    Arr.map(({ at }) => placeText(at)),
  );
  return `${name}: ${Arr.join(places, ", ")}`;
};

const byName = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
): readonly Arr.NonEmptyReadonlyArray<WrittenPlugin<Rule>>[] =>
  Rec.values(Arr.groupBy(writtenIn(layers), ({ name }) => name));

/** @internal */
export const clashesIn = <Rule, Own>(layers: readonly Layer<Rule, Own>[]): readonly string[] =>
  pipe(byName(layers), Arr.filter(isClash), Arr.map(clashText));

const loaded = <Rule>({
  name,
  plugin,
}: WrittenPlugin<Rule>): Effect.Effect<
  readonly [string, Plugin<Rule | NativeRule>],
  ToolError,
  ToolServices
> => {
  if (isNativePlugin(plugin)) {
    return Effect.map(loadNativePlugin(plugin.native), (found) => [name, found] as const);
  }
  return Effect.succeed([name, plugin]);
};

/** @internal */
export const pluginsOf: <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
) => Effect.Effect<Plugins<Rule | NativeRule>, ToolError, ToolServices> = Effect.fn(
  function* pluginsOf<Rule, Own>(
    layers: readonly Layer<Rule, Own>[],
  ): Effect.fn.Return<Plugins<Rule | NativeRule>, ToolError, ToolServices> {
    const clashes = clashesIn(layers);
    if (Arr.isReadonlyArrayNonEmpty(clashes)) {
      return yield* checksFailed(
        "extends の層が plugins の同じ名前に別のプラグインを書いている。どちらかの名前を変える",
        clashes,
      );
    }
    const named = pipe(byName(layers), Arr.map(Arr.headNonEmpty));
    const found = yield* Effect.forEach(named, loaded, { concurrency: 1 });
    const all = Rec.fromEntries(found);
    yield* loadLanguagesOf(rulesIn(all));
    return all;
  },
);
