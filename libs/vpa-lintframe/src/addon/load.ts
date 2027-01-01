import { createRequire } from "node:module";

import { reasonOf } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Result,
  String as Str,
  pipe,
} from "effect";

import { addonFileOf, platformTarget } from "./target.ts";
import { withSpans } from "./trace.ts";

type ToolError = Effect.Error<typeof installAll>;

export interface AddonSource<Addon> {
  readonly packageName: string;
  readonly binary: string;
  readonly from: string;
  readonly isAddon: (value: unknown) => value is Addon;
}

const failedWith =
  (message: string) =>
  (cause: unknown): ToolError =>
    checksFailed(`${message}: ${String(cause)}`);

const exportsOf = (value: unknown): string =>
  pipe(
    Option.liftPredicate(value, Predicate.isObject),
    Option.match({
      onNone: () => typeof value,
      onSome: (found) => Arr.join(Rec.keys(found), ", "),
    }),
  );

const firstLineOf = (text: string): string => pipe(Str.split(text, "\n"), Arr.headNonEmpty);

const foundAt =
  (resolve: (specifier: string) => string) =>
  (specifier: string): Result.Result<string, string> =>
    Result.try({
      try: () => resolve(specifier),
      catch: (cause) => `${specifier}: ${firstLineOf(reasonOf(cause))}`,
    });

const fileAmong = (
  specifiers: readonly string[],
  resolve: (specifier: string) => string,
): Effect.Effect<string, ToolError> => {
  const [files, reasons] = pipe(specifiers, Arr.map(foundAt(resolve)), Arr.separate);
  return pipe(
    Arr.head(files),
    Effect.fromOption,
    Effect.mapError(() => checksFailed("アドオンが無い。探した所", reasons)),
  );
};

/** @stability experimental */
export const loadAddon = <Addon>({
  packageName,
  binary,
  from,
  isAddon,
}: AddonSource<Addon>): Effect.Effect<Addon, ToolError> =>
  Effect.gen(function* load() {
    const requireFrom = createRequire(from);
    const file = yield* fileAmong(
      [`${packageName}/native/${addonFileOf(binary)}`, `${packageName}-${platformTarget()}`],
      (specifier) => requireFrom.resolve(specifier),
    );
    const found = yield* Effect.try({
      try: (): unknown => requireFrom(file),
      catch: failedWith(`${file} を読み込めない`),
    });
    return yield* Effect.succeed(found).pipe(
      Effect.filterOrFail(isAddon, (value) =>
        checksFailed(`${file} は ${binary} のアドオンではない: ${exportsOf(value)}`),
      ),
    );
  });

export interface AddonCall<Addon extends object, Result> {
  readonly addon: Effect.Effect<Addon, ToolError>;
  readonly name: string;
  readonly files: number;
  readonly call: (addon: Addon) => Result;
}

/** @stability experimental */
export const callAddon = <Addon extends object, Result>({
  addon,
  name,
  files,
  call,
}: AddonCall<Addon, Result>): Effect.Effect<Result, ToolError> =>
  addon.pipe(
    Effect.flatMap((loaded) =>
      Effect.try({ try: () => call(loaded), catch: failedWith("アドオンが失敗した") }).pipe(
        withSpans(loaded),
      ),
    ),
    Effect.withSpan(`${name}.native`, { attributes: { [`${name}.files`]: files } }),
  );
