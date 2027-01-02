import { createRequire } from "node:module";

import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";

import type { ToolError } from "#/tool-types.ts";

import { fileAmong } from "./file-among.ts";
import { addonFileOf, platformTarget } from "./target.ts";
import { withSpans } from "./trace.ts";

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

/** @stability experimental */
export const loadAddon: <Addon>(request: AddonSource<Addon>) => Effect.Effect<Addon, ToolError> =
  Effect.fn(function* loadAddon<Addon>({
    packageName,
    binary,
    from,
    isAddon,
  }: AddonSource<Addon>): Effect.fn.Return<Addon, ToolError> {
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
