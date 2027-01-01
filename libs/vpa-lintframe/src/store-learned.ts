import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import type { Digest } from "effect/crypto";

import { saveCache } from "./cache.ts";
import type { Draft, Entries } from "./cache.ts";
import type { Files } from "./digest.ts";
import { keyOf } from "./keyed-files.ts";
import type { Keyed } from "./keyed-files.ts";
import type { Known } from "./known.ts";
import { looksAfter } from "./looks.ts";
import type { Looks } from "./looks.ts";
import type { Memory } from "./remember.ts";
import { settledAmong } from "./settled.ts";

/** @hime5 vpa-lintframe.store-learned.concurrency */
const CONCURRENCY = 64;

/** @hime5 vpa-lintframe.store-learned.storing */
interface Storing extends Known {
  readonly draft: Draft;
  readonly keyed: Keyed<unknown>;
  readonly learned: ReadonlyMap<string, Memory>;
  readonly keepsOthers: boolean;
}

/** @hime5 vpa-lintframe.store-learned.answer */
interface Answer extends Memory {
  readonly path: string;
  readonly rules: string;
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

const answersIn = ({ keyed, learned }: Storing): readonly Answer[] =>
  pipe(
    keyed.files,
    Arr.map(({ path, rules }) =>
      pipe(
        Option.fromUndefinedOr(learned.get(path)),
        Option.map((memory) => ({ ...memory, path, rules })),
      ),
    ),
    Arr.getSomes,
  );

const readBy = ({ reads }: Answer): readonly string[] =>
  pipe(
    reads,
    Option.getOrElse(() => []),
  );

const looksTheSame =
  (before: Looks, after: Looks) =>
  ({ path }: Answer): boolean => {
    const textIn = (looks: Looks): Option.Option<string> =>
      pipe(
        Option.fromUndefinedOr(looks.get(path)),
        Option.map(({ text }) => text),
      );
    return Option.exists(textIn(after), (text) => Option.contains(textIn(before), text));
  };

const entryOf =
  (looks: Looks) =>
  (
    answer: Answer,
  ): Effect.Effect<Option.Option<readonly [string, Entries[string]]>, never, Digest.Digest> =>
    Effect.map(
      keyOf(looks, answer),
      Option.map(
        (key) => [answer.path, { key, findings: answer.findings, reads: answer.reads }] as const,
      ),
    );

/** @internal */
export const storeLearned = (storing: Storing): Effect.Effect<void, never, Files> =>
  Effect.gen(function* store() {
    const { cache, draft, keyed, repository } = storing;
    const answers = answersIn(storing);
    const read = new Set(pipe(answers, Arr.flatMap(readBy)));
    const paths = pipe(
      answers,
      Arr.map(({ path }) => path),
    );
    const looks = yield* looksAfter(repository, [...paths, ...read]);
    const settled = yield* settledAmong({ root: cache.root, time: draft.time }, { looks, read });
    const isSettled = (answer: Answer): boolean =>
      pipe(
        [answer.path, ...readBy(answer)],
        Arr.every((path) => settled.has(path)),
      );
    const isUnchanged = looksTheSame(keyed.looks, looks);
    const entries = yield* Effect.forEach(
      pipe(answers, Arr.filter(isUnchanged), Arr.filter(isSettled)),
      entryOf(looks),
      { concurrency: CONCURRENCY },
    );
    yield* Arr.match(Arr.getSomes(entries), {
      onEmpty: () => Effect.void,
      onNonEmpty: (stored) =>
        saveCache(cache, draft, { ...keptEntries(storing), ...Rec.fromEntries(stored) }),
    });
  });
