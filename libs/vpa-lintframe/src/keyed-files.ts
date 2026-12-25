import { Array as Arr, Effect, Formatter, Option, Record as Rec, pipe } from "effect";
import type { Digest } from "effect/crypto";

import { saveCache } from "./cache.ts";
import type { Cache, Draft, Entries, Files } from "./cache.ts";
import { digestOf } from "./digest.ts";
import type { Planned } from "./group.ts";
import type { Known } from "./known.ts";
import { looksAfter, looksBefore } from "./looks.ts";
import type { Looks } from "./looks.ts";
import type { Memory, Target } from "./remember.ts";
import { ruleSetOf } from "./rule-set.ts";
import { settledAmong } from "./settled.ts";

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

const lookOf = (looks: Looks, path: string): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(looks.get(path)),
    Option.map(({ text }) => text),
  );

const keyOf = (
  rules: string,
  looks: Looks,
  path: string,
): Effect.Effect<Option.Option<string>, never, Digest.Digest> =>
  Option.match(lookOf(looks, path), {
    onNone: () => Effect.succeedNone,
    onSome: (look) => Effect.asSome(digestOf(Arr.join([rules, look], "\n"))),
  });

const textOf = (rules: Planned<unknown>["rules"]): string =>
  pipe(
    rules,
    Arr.map(({ id, options }) => [id, options]),
    Formatter.format,
  );

const keyedFile =
  <Rule>({ entries }: Cache, looks: Looks, alike: Pick<KeyedFile<Rule>, "ruleSet" | "rules">) =>
  ({ path }: Planned<Rule>): Effect.Effect<KeyedFile<Rule>, never, Digest.Digest> =>
    Effect.map(keyOf(alike.rules, looks, path), (key) => {
      const memory = pipe(
        Rec.get(entries, path),
        Option.filter((entry) => Option.contains(key, entry.key)),
      );
      return { ...alike, path, memory };
    });

/** @internal */
export const keyedFiles = <Rule>(
  { cache, repository }: Known,
  planned: readonly Planned<Rule>[],
): Effect.Effect<Keyed<Rule>, never, Files> =>
  Effect.gen(function* keyed() {
    const looks = yield* looksBefore(
      repository,
      pipe(
        planned,
        Arr.map(({ path }) => path),
      ),
    );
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

/** @hime5 vpa-lintframe.keyed-files.storing */
interface Storing extends Known {
  readonly draft: Draft;
  readonly keyed: Keyed<unknown>;
  readonly learned: ReadonlyMap<string, Memory>;
  readonly keepsOthers: boolean;
}

const keptEntries = ({ cache: { entries }, keyed: { files }, keepsOthers }: Storing): Entries => {
  if (keepsOthers) {
    return entries;
  }
  const paths = new Set(
    pipe(
      files,
      Arr.map(({ path }) => path),
    ),
  );
  return pipe(
    entries,
    Rec.filter((_entry, path) => paths.has(path)),
  );
};

const entryOf =
  ({ learned }: Storing, looks: Looks) =>
  ({
    path,
    rules,
  }: KeyedFile<unknown>): Effect.Effect<
    Option.Option<readonly [string, Entries[string]]>,
    never,
    Digest.Digest
  > =>
    Effect.map(keyOf(rules, looks, path), (known) =>
      Option.gen(function* entry() {
        const key = yield* known;
        const { findings } = yield* Option.fromUndefinedOr(learned.get(path));
        return [path, { key, findings }] as const;
      }),
    );

/** @internal */
export const storeLearned = (storing: Storing): Effect.Effect<void, never, Files> =>
  Effect.gen(function* store() {
    const { cache, draft, keyed, learned, repository } = storing;
    const looks = yield* looksAfter(repository, learned.keys());
    const settled = yield* settledAmong({ root: cache.root, time: draft.time }, looks);
    const isUnchanged = ({ path }: KeyedFile<unknown>): boolean =>
      settled.has(path) &&
      Option.exists(lookOf(looks, path), (look) =>
        Option.contains(lookOf(keyed.looks, path), look),
      );
    const entries = yield* Effect.forEach(
      pipe(keyed.files, Arr.filter(isUnchanged)),
      entryOf(storing, looks),
      { concurrency: CONCURRENCY },
    );
    yield* Arr.match(Arr.getSomes(entries), {
      onEmpty: () => Effect.void,
      onNonEmpty: (stored) =>
        saveCache(cache, draft, { ...keptEntries(storing), ...Rec.fromEntries(stored) }),
    });
  });
