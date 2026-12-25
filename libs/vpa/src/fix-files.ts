import { sha256Of } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Clock,
  Effect,
  FileSystem,
  Formatter,
  HashMap,
  Number as Num,
  Option,
  Order,
  Path,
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

/** @hime5 vpa.fix-files.no-pass */
const NO_PASS = 0;

/** @hime5 vpa.fix-files.concurrency */
const CONCURRENCY = 8;

/** @hime5 vpa.fix-files.settling-time */
const SETTLING_TIME = 2000;

/** @hime5 vpa.fix-files.literal */
const LITERAL = ":(literal)";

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

/** @hime5 vpa.fix-files.state */
interface State {
  readonly stamp: string;
  readonly digest: Option.Option<string>;
}

const stampOf = ({ ino, mtime, size }: FileSystem.File.Info): string =>
  Formatter.format([ino, mtime, size]);

const stateIn = (
  root: string,
  file: string,
): Effect.Effect<Option.Option<State>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* state() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.join(root, file);
    const now = yield* Clock.currentTimeMillis;
    const info = yield* fs.stat(target);
    const isSettled = Option.exists(info.mtime, (time) => time.getTime() < now - SETTLING_TIME);
    const digest = yield* fs
      .readFile(target)
      .pipe(Effect.flatMap(sha256Of), Effect.when(Effect.succeed(!isSettled)));
    return { stamp: stampOf(info), digest };
  }).pipe(Effect.option);

/** @hime5 vpa.fix-files.states */
type States = HashMap.HashMap<string, State>;

const statesOf = (
  root: string,
  files: readonly string[],
): Effect.Effect<States, never, FileSystem.FileSystem | Path.Path> =>
  Effect.forEach(
    files,
    (file) => stateIn(root, file).pipe(Effect.map(Option.map((state) => [file, state] as const))),
    { concurrency: CONCURRENCY },
  ).pipe(Effect.map((states) => HashMap.fromIterable(Arr.getSomes(states))));

/** @hime5 vpa.fix-files.read */
interface Read {
  readonly target: string;
  readonly bytes: Uint8Array;
}

const isStill =
  (state: State) =>
  (stamp: string, digest: string): boolean =>
    stamp === state.stamp &&
    Option.match(state.digest, { onNone: () => true, onSome: (before) => before === digest });

const readUnchanged = (
  root: string,
  { file, state }: FixableFile,
): Effect.Effect<Option.Option<Read>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.join(root, file);
    const bytes = yield* fs.readFile(target);
    const stamp = yield* Effect.map(fs.stat(target), stampOf);
    const digest = yield* sha256Of(bytes);
    return Option.liftPredicate({ target, bytes }, () => isStill(state)(stamp, digest));
  }).pipe(Effect.option, Effect.map(Option.flatten));

/** @hime5 vpa.fix-files.fixable-file */
interface FixableFile {
  readonly file: string;
  readonly state: State;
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
  (
    given: FixableFile,
  ): Effect.Effect<readonly string[], ToolError, FileSystem.FileSystem | Path.Path> =>
    readUnchanged(root, given).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed(true),
          onSome: (unchanged) => writeFixed(unchanged, given),
        }),
      ),
      Effect.map((isChanged) =>
        pipe(
          [given.file],
          Arr.filter(() => isChanged),
        ),
      ),
    );

const changedBy = (
  root: string,
  states: States,
  findings: readonly Finding[],
): Effect.Effect<readonly string[], ToolError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* changed() {
    const byFile = Map.groupBy(fixableIn(findings), ({ file }) => file);
    const files = pipe(
      Arr.fromIterable(byFile),
      Arr.map(([file, fixables]) =>
        pipe(
          HashMap.get(states, file),
          Option.map((state): FixableFile => ({ file, state, fixables })),
        ),
      ),
      Arr.getSomes,
    );
    const [names, failures] = yield* Effect.partition(files, fixFile(root), { concurrency: 1 });
    yield* pipe(
      failures,
      Arr.map(({ message }) => message),
      failWithAll,
    );
    return Arr.flatten(names);
  });

interface Fixing<Failure, Services> {
  readonly root: string;
  readonly given: readonly string[];
  readonly takesPathspecs: boolean;
  readonly check: (given: readonly string[]) => Effect.Effect<Outcome, Failure, Services>;
}

/** @hime5 vpa.fix-files.nothing-found */
const NOTHING_FOUND: Outcome = { findings: [] };

const literally = Arr.map((file: string) => `${LITERAL}${file}`);

/** @hime5 vpa.fix-files.fixed */
interface Fixed {
  readonly outcome: Outcome;
  readonly changed: readonly string[];
}

const checkAndFix = <Failure, Services>(
  { root, given, takesPathspecs, check }: Fixing<Failure, Services>,
  files: Option.Option<readonly string[]>,
): Effect.Effect<Fixed, Failure | ToolError, Services | ToolServices> =>
  Effect.gen(function* fixed() {
    const pathspecs = pipe(
      given,
      Arr.filter(() => takesPathspecs),
    );
    const listed = yield* Option.match(files, {
      onNone: () => listGitFiles(root, pathspecs),
      onSome: (some) => Effect.succeed(some),
    });
    const states = yield* statesOf(root, listed);
    const outcome = yield* Option.match(files, {
      onNone: () => check(given),
      onSome: (some) =>
        check(literally(some)).pipe(Effect.orElseSucceed((): Outcome => NOTHING_FOUND)),
    });
    const changed = yield* changedBy(root, states, outcome.findings);
    return { outcome, changed };
  });

/** @hime5 vpa.fix-files.pass */
interface Pass {
  readonly left: number;
  readonly files: Option.Option<readonly string[]>;
}

/** @internal */
export const fixing = <Failure, Services>(
  request: Fixing<Failure, Services>,
): Effect.Effect<Outcome, Failure | ToolError, Services | ToolServices> => {
  const pass = ({
    left,
    files,
  }: Pass): Effect.Effect<Outcome, Failure | ToolError, Services | ToolServices> =>
    Effect.gen(function* passOver() {
      if (left === NO_PASS) {
        return yield* request.check(request.given);
      }
      const { outcome, changed } = yield* checkAndFix(request, files);
      if (Arr.isReadonlyArrayNonEmpty(changed)) {
        const isLimitable = request.takesPathspecs && outcome.readsWholeRepository !== true;
        return yield* pass({
          left: left - ONE_PASS,
          files: Option.liftPredicate(changed, () => isLimitable),
        });
      }
      if (Option.isSome(files)) {
        return yield* pass({ left, files: Option.none() });
      }
      return outcome;
    });
  return pass({ left: PASSES, files: Option.none() }).pipe(Effect.withSpan("vpa.fix"));
};
