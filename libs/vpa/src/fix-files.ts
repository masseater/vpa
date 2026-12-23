import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import type { Finding, Fix, Outcome } from "./diagnostic.ts";

/** @hime5 vpa.fix-files.passes */
const PASSES = 10;

/** @hime5 vpa.fix-files.before-text */
const BEFORE_TEXT = -1;

/** @hime5 vpa.fix-files.text-start */
const TEXT_START = 0;

/** @hime5 vpa.fix-files.one-pass */
const ONE_PASS = 1;

/** @hime5 vpa.fix-files.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 vpa.fix-files.fixable */
interface Fixable {
  readonly file: string;
  readonly fix: Fix;
}

const startOf = ({ range: [start] }: Fix): number => start;

const endOf = ({ range: [, end] }: Fix): number => end;

const byRange: Order.Order<Fixable> = Order.combine(
  Order.mapInput(Order.Number, ({ fix }: Fixable) => startOf(fix)),
  Order.mapInput(Order.Number, ({ fix }: Fixable) => endOf(fix)),
);

const fixableIn = (findings: readonly Finding[]): readonly Fixable[] =>
  pipe(
    findings,
    Arr.map(({ file, fix }) =>
      pipe(
        Option.fromUndefinedOr(fix),
        Option.map((given): Fixable => ({ file, fix: given })),
      ),
    ),
    Arr.getSomes,
  );

const fixedText = (text: string, fixables: readonly Fixable[]): string => {
  const parts: string[] = [];
  let kept = TEXT_START;
  let last = BEFORE_TEXT;
  for (const { fix } of Arr.sort(fixables, byRange)) {
    const [start, end] = fix.range;
    if (start > last && end >= start && end <= text.length) {
      parts.push(Str.slice(kept, start)(text), fix.text);
      kept = end;
      last = end;
    }
  }
  return `${Arr.join(parts, "")}${Str.slice(kept)(text)}`;
};

/** @hime5 vpa.fix-files.written */
interface Written {
  readonly mark: string;
  readonly text: string;
}

const decode = Option.liftThrowable((bytes: Uint8Array) =>
  new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(bytes),
);

const writtenIn = (bytes: Uint8Array): Option.Option<Written> =>
  pipe(
    decode(bytes),
    Option.map((all) =>
      pipe(
        Option.liftPredicate(all, Str.startsWith(BYTE_ORDER_MARK)),
        Option.match({
          onNone: () => ({ mark: "", text: all }),
          onSome: (marked) => ({
            mark: BYTE_ORDER_MARK,
            text: Str.slice(BYTE_ORDER_MARK.length)(marked),
          }),
        }),
      ),
    ),
  );

const fixFile = Effect.fn(function* fixFile(
  root: string,
  file: string,
  fixables: readonly Fixable[],
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(root, file);
  const bytes = yield* fs.readFile(target);
  const fixed = pipe(
    writtenIn(bytes),
    Option.map(({ mark, text }) => ({ mark, text, next: fixedText(text, fixables) })),
    Option.filter(({ text, next }) => text !== next),
  );
  yield* Option.match(fixed, {
    onNone: () => Effect.void,
    onSome: ({ mark, next }) => fs.writeFileString(target, `${mark}${next}`),
  });
  return Option.isSome(fixed);
});

/** @internal */
export const fixing = <Failure, Services>(
  root: string,
  check: Effect.Effect<Outcome, Failure, Services>,
): Effect.Effect<
  Outcome,
  Effect.Error<ReturnType<typeof fixFile>> | Failure,
  FileSystem.FileSystem | Path.Path | Services
> => {
  const pass = (
    left: number,
  ): Effect.Effect<
    Outcome,
    Effect.Error<ReturnType<typeof fixFile>> | Failure,
    FileSystem.FileSystem | Path.Path | Services
  > =>
    Effect.gen(function* checkAndFix() {
      const outcome = yield* check;
      if (left === TEXT_START) {
        return outcome;
      }
      const files = Arr.groupBy(fixableIn(outcome.findings), ({ file }) => file);
      const changed = yield* Effect.forEach(
        Rec.toEntries(files),
        ([file, fixables]) => fixFile(root, file, fixables),
        { concurrency: 1 },
      );
      if (Arr.contains(changed, true)) {
        return yield* pass(left - ONE_PASS);
      }
      return outcome;
    });
  return pass(PASSES).pipe(Effect.withSpan("vpa.fix"));
};
