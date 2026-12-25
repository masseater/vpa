import { sha256Of } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Formatter,
  HashMap,
  Number as Num,
  Option,
  Order,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import type { Finding, Fix, Outcome } from "./diagnostic.ts";
import { checksFailed, failWithAll } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import { listGitFiles } from "./git.ts";
import type { ToolServices } from "./tool.ts";

/** @hime5 vpa.fix-files.passes */
const PASSES = 10;

/** @hime5 vpa.fix-files.before-text */
const BEFORE_TEXT = -1;

/** @hime5 vpa.fix-files.text-start */
const TEXT_START = 0;

/** @hime5 vpa.fix-files.one-pass */
const ONE_PASS = 1;

/** @hime5 vpa.fix-files.concurrency */
const CONCURRENCY = 8;

/** @hime5 vpa.fix-files.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 vpa.fix-files.fixable */
interface Fixable {
  readonly rule: string;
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
    Arr.map(({ rule, file, fix }) =>
      pipe(
        Option.fromUndefinedOr(fix),
        Option.map((given): Fixable => ({ rule, file, fix: given })),
      ),
    ),
    Arr.getSomes,
  );

const misplacedIn = (text: string, fixables: readonly Fixable[]): readonly string[] => {
  const isInOrder = ({ fix }: Fixable): boolean =>
    Num.between(startOf(fix), { minimum: TEXT_START, maximum: endOf(fix) });
  return pipe(
    fixables,
    Arr.filter((fixable) => !isInOrder(fixable) || endOf(fixable.fix) > text.length),
    Arr.map(
      ({ rule, file, fix }) =>
        `${rule} が ${file} に付けた修正の範囲 [${startOf(fix)}, ${endOf(fix)}] は、長さ ${text.length} の本文に当てられない`,
    ),
  );
};

const fixedText = (text: string, fixables: readonly Fixable[]): string => {
  const parts: string[] = [];
  let kept = TEXT_START;
  let last = BEFORE_TEXT;
  for (const { fix } of Arr.sort(fixables, byRange)) {
    const [start, end] = fix.range;
    if (start > last) {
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

/** @hime5 vpa.fix-files.read */
interface Read {
  readonly target: string;
  readonly bytes: Uint8Array;
  readonly state: string;
}

const readIn = (
  root: string,
  file: string,
): Effect.Effect<Option.Option<Read>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.join(root, file);
    const { ino, mtime } = yield* fs.stat(target);
    const bytes = yield* fs.readFile(target);
    const digest = yield* sha256Of(bytes);
    return { target, bytes, state: Formatter.format([digest, ino, mtime]) };
  }).pipe(Effect.option);

const statesOf = Effect.fn(function* statesOf(root: string, given: readonly string[]) {
  const files = yield* listGitFiles(root, given);
  const states = yield* Effect.forEach(
    files,
    (file) =>
      readIn(root, file).pipe(
        Effect.map(Option.map(({ state }): readonly [string, string] => [file, state])),
      ),
    { concurrency: CONCURRENCY },
  );
  return HashMap.fromIterable(Arr.getSomes(states));
});

/** @hime5 vpa.fix-files.fixable-file */
interface FixableFile {
  readonly file: string;
  readonly state: string;
  readonly fixables: readonly Fixable[];
}

const writeFixed = Effect.fn(function* writeFixed(
  { target, bytes }: Read,
  { file, fixables }: FixableFile,
) {
  const fs = yield* FileSystem.FileSystem;
  const { mark, text } = yield* Effect.fromOption(writtenIn(bytes)).pipe(
    Effect.mapError(() =>
      checksFailed(`${file} は UTF-8 ではないので、修正を当てられない。UTF-8 で保存し直す`),
    ),
  );
  yield* failWithAll(misplacedIn(text, fixables));
  const fixed = fixedText(text, fixables);
  if (fixed === text) {
    return false;
  }
  yield* fs.writeFileString(target, `${mark}${fixed}`);
  return true;
});

const fixFile =
  (root: string) =>
  (given: FixableFile): Effect.Effect<boolean, ToolError, FileSystem.FileSystem | Path.Path> =>
    readIn(root, given.file).pipe(
      Effect.map(Option.filter((now) => now.state === given.state)),
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed(true),
          onSome: (unchanged) => writeFixed(unchanged, given),
        }),
      ),
    );

interface Fixing<Failure, Services> {
  readonly root: string;
  readonly given: readonly string[];
  readonly check: Effect.Effect<Outcome, Failure, Services>;
}

/** @internal */
export const fixing = <Failure, Services>({
  root,
  given,
  check,
}: Fixing<Failure, Services>): Effect.Effect<
  Outcome,
  Failure | ToolError,
  Services | ToolServices
> => {
  const pass = (
    left: number,
  ): Effect.Effect<Outcome, Failure | ToolError, Services | ToolServices> =>
    Effect.gen(function* checkAndFix() {
      if (left === TEXT_START) {
        return yield* check;
      }
      const states = yield* statesOf(root, given);
      const outcome = yield* check;
      const files = pipe(
        Arr.groupBy(fixableIn(outcome.findings), ({ file }) => file),
        Rec.toEntries,
        Arr.map(([file, fixables]) =>
          pipe(
            HashMap.get(states, file),
            Option.map((state): FixableFile => ({ file, state, fixables })),
          ),
        ),
        Arr.getSomes,
      );
      const [changed, failures] = yield* Effect.partition(files, fixFile(root), {
        concurrency: 1,
      });
      yield* pipe(
        failures,
        Arr.map(({ message }) => message),
        failWithAll,
      );
      if (Arr.contains(changed, true)) {
        return yield* pass(left - ONE_PASS);
      }
      return outcome;
    });
  return pass(PASSES).pipe(Effect.withSpan("vpa.fix"));
};
