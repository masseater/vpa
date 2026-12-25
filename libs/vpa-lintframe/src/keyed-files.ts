import { Array as Arr, Effect, Formatter, Option, Record as Rec, pipe } from "effect";
import type { Digest } from "effect/crypto";

import type { Cache } from "./cache.ts";
import { digestOf } from "./digest.ts";
import type { Files } from "./digest.ts";
import type { Planned } from "./group.ts";
import type { Known } from "./known.ts";
import { looksBefore } from "./looks.ts";
import type { Looks } from "./looks.ts";
import type { Memory, Target } from "./remember.ts";
import { ruleSetOf } from "./rule-set.ts";

/** @hime5 vpa-lintframe.keyed-files.concurrency */
const CONCURRENCY = 64;

/** @internal */
export interface KeyedFile<Rule> extends Target<Rule> {
  readonly rules: string;
}

/** @internal */
export interface Keyed<Rule> {
  readonly files: readonly KeyedFile<Rule>[];
  readonly looks: Looks;
}

/**
 * @hime5 vpa-lintframe.keyed-files.answer
 * @internal
 */
export interface Answer extends Pick<Memory, "reads"> {
  readonly path: string;
  readonly rules: string;
}

/** @internal */
export const keyOf = (
  looks: Looks,
  { path, reads, rules }: Answer,
): Effect.Effect<Option.Option<string>, never, Digest.Digest> => {
  const others = pipe(
    reads,
    Option.getOrElse((): readonly string[] => []),
  );
  const seen = pipe(
    [path, ...others],
    Arr.map((place) => Option.fromUndefinedOr(looks.get(place))),
    Option.all,
  );
  return Option.match(seen, {
    onNone: () => Effect.succeedNone,
    onSome: (all) => {
      const texts = pipe(
        all,
        Arr.map(({ text }) => text),
      );
      return Effect.asSome(digestOf(Arr.join([rules, ...texts], "\n")));
    },
  });
};

const textOf = (rules: Planned<unknown>["rules"]): string =>
  pipe(
    rules,
    Arr.map(({ id, options }) => [id, options]),
    Formatter.format,
  );

const keyedFile =
  <Rule>({ entries }: Cache, looks: Looks, alike: Pick<KeyedFile<Rule>, "ruleSet" | "rules">) =>
  ({ path }: Planned<Rule>): Effect.Effect<KeyedFile<Rule>, never, Digest.Digest> =>
    Option.match(Rec.get(entries, path), {
      onNone: () => Effect.succeed({ ...alike, path, memory: Option.none() }),
      onSome: (entry) =>
        Effect.map(keyOf(looks, { path, rules: alike.rules, reads: entry.reads }), (key) => ({
          ...alike,
          path,
          memory: Option.liftPredicate(entry, () => Option.contains(key, entry.key)),
        })),
    });

const pathsToLookAt = (
  { entries }: Cache,
  planned: readonly Planned<unknown>[],
): readonly string[] => {
  const paths = pipe(
    planned,
    Arr.map(({ path }) => path),
  );
  const read = pipe(
    paths,
    Arr.map((path) => Rec.get(entries, path)),
    Arr.getSomes,
    Arr.map(({ reads }) => reads),
    Arr.getSomes,
    Arr.flatten,
  );
  return [...paths, ...read];
};

/** @internal */
export const keyedFiles = <Rule>(
  { cache, repository }: Known,
  planned: readonly Planned<Rule>[],
): Effect.Effect<Keyed<Rule>, never, Files> =>
  Effect.gen(function* keyed() {
    const looks = yield* looksBefore(repository, pathsToLookAt(cache, planned));
    const files = yield* Effect.forEach(
      Map.groupBy(planned, ({ rules }) => rules),
      ([active, alike]) =>
        Effect.gen(function* keyedAlike() {
          const rules = yield* digestOf(textOf(active));
          const ruleSet = ruleSetOf(active);
          return yield* Effect.forEach(alike, keyedFile(cache, looks, { ruleSet, rules }), {
            concurrency: CONCURRENCY,
          });
        }),
      { concurrency: 1 },
    );
    return { files: Arr.flatten(files), looks };
  });
