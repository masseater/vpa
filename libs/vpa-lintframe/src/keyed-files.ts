import { Array as Arr, Effect, Option, Path, Record as Rec, pipe } from "effect";
import type { FileSystem, PlatformError } from "effect";

import { isSettled, saveCache } from "./cache.ts";
import type { Cache, Draft, Entries } from "./cache.ts";
import { digestOfFile } from "./digest.ts";
import type { Planned } from "./group.ts";
import type { Memory, Target } from "./remember.ts";
import { ruleSetOf } from "./rule-set.ts";
import type { RuleSet } from "./rule-set.ts";

/** @hime5 vpa-lintframe.keyed-files.files */
type Files = FileSystem.FileSystem | Path.Path;

/** @hime5 vpa-lintframe.keyed-files.concurrency */
const CONCURRENCY = 64;

/** @internal */
export interface KeyedFile<Rule> extends Target<Rule> {
  readonly key: Option.Option<string>;
}

const keyOf = (
  file: string,
  { digest }: RuleSet<unknown>,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.map(digestOfFile(file), (content) => `${digest}-${content}`);

const keyedFile =
  <Rule>({ root, entries }: Cache, ruleSet: RuleSet<Rule>) =>
  ({ path: file }: Planned<Rule>): Effect.Effect<KeyedFile<Rule>, never, Files> =>
    Effect.gen(function* keyed() {
      const path = yield* Path.Path;
      const key = yield* Effect.option(keyOf(path.join(root, file), ruleSet));
      const memory = pipe(
        Rec.get(entries, file),
        Option.filter((entry) => Option.contains(key, entry.key)),
      );
      return { path: file, ruleSet, key, memory };
    });

/** @internal */
export const keyedFiles = <Rule>(
  cache: Cache,
  planned: readonly Planned<Rule>[],
): Effect.Effect<readonly KeyedFile<Rule>[], never, Files> =>
  Effect.forEach(
    Map.groupBy(planned, ({ rules }) => rules),
    ([rules, files]) =>
      Effect.gen(function* keyedAlike() {
        const ruleSet = yield* ruleSetOf(rules);
        return yield* Effect.forEach(files, keyedFile(cache, ruleSet), {
          concurrency: CONCURRENCY,
        });
      }),
    { concurrency: 1 },
  ).pipe(Effect.map(Arr.flatten));

/** @hime5 vpa-lintframe.keyed-files.storing */
interface Storing {
  readonly cache: Cache;
  readonly draft: Draft;
  readonly files: readonly KeyedFile<unknown>[];
  readonly learned: ReadonlyMap<string, Memory>;
  readonly keepsOthers: boolean;
}

const settledEntry =
  ({ cache: { root }, draft, learned }: Storing) =>
  ({
    path: file,
    ruleSet,
    key: before,
  }: KeyedFile<unknown>): Effect.Effect<
    Option.Option<readonly [string, Entries[string]]>,
    never,
    Files
  > =>
    Effect.gen(function* settled() {
      const path = yield* Path.Path;
      const memory = yield* Effect.fromOption(Option.fromUndefinedOr(learned.get(file)));
      const isUntouched = yield* isSettled(draft, path.join(root, file));
      const key = yield* keyOf(path.join(root, file), ruleSet);
      yield* Effect.succeed(key).pipe(
        Effect.filterOrFail((after) => isUntouched && Option.contains(before, after)),
      );
      return [file, { key, findings: memory.findings }] as const;
    }).pipe(Effect.option);

const keptEntries = ({ cache: { entries }, files, keepsOthers }: Storing): Entries => {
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

/** @internal */
export const storeLearned = (storing: Storing): Effect.Effect<void, never, Files> =>
  Effect.forEach(storing.files, settledEntry(storing), { concurrency: CONCURRENCY }).pipe(
    Effect.map(Arr.getSomes),
    Effect.flatMap(
      Arr.match({
        onEmpty: () => Effect.void,
        onNonEmpty: (settled) =>
          saveCache(storing.cache, storing.draft, {
            ...keptEntries(storing),
            ...Rec.fromEntries(settled),
          }),
      }),
    ),
  );
