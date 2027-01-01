import { Array as Arr, Effect, Option, Record as Rec, Result, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { presetError } from "./problem.ts";
import type { PresetError, Problem } from "./problem.ts";
import { fieldsIn, joined, recordOf } from "./section.ts";
import type { Section } from "./section.ts";
import { settled } from "./settle.ts";
import { builtSections, readSources } from "./sources.ts";
import type { Catalog, Given, Source } from "./sources.ts";
import { topicsIn } from "./topics.ts";

type Composing<From> = (
  sources: readonly From[],
  keys: Option.Option<readonly string[]>,
) => Effect.Effect<UserConfig, PresetError>;

/** @hime5 vpa-presets.compose.compose */
export type Compose = Composing<Source>;

const composed = (sections: readonly Section[]): Result.Result<UserConfig, readonly Problem[]> => {
  const [topics, mistakes] = pipe(
    Rec.toEntries(fieldsIn(sections)),
    Arr.map(([key, given]) => topicsIn(key, given)),
    Arr.separate,
  );
  const [parts, unsettled] = pipe(Arr.flatten(topics), Arr.map(settled), Arr.separate);
  const problems = Arr.flatten([...mistakes, ...unsettled]);
  if (Arr.isReadonlyArrayNonEmpty(problems)) {
    return Result.fail(problems);
  }
  const settings = joined(Arr.flatten(parts));
  return Result.succeed(recordOf(settings));
};

export const composeFrom =
  (catalog: Catalog): Composing<Given> =>
  (sources, keys) => {
    const isWanted = (key: string): boolean =>
      Option.match(keys, { onNone: () => true, onSome: Arr.contains(key) });
    return Effect.fromResult(readSources(catalog, sources)).pipe(
      Effect.flatMap((sections) => builtSections(sections, isWanted)),
      Effect.flatMap((sections) => Effect.fromResult(composed(sections))),
      Effect.mapError(presetError),
    );
  };
