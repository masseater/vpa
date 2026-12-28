import { createRequire } from "node:module";

import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";

import type { FailWith } from "./fail.ts";
import { addonFileOf, platformTarget } from "./target.ts";
import { withSpans } from "./trace.ts";
import type { Traced } from "./trace.ts";

export interface AddonSource<Addon, Failure> {
  readonly packageName: string;
  readonly binary: string;
  readonly from: string;
  readonly isAddon: (value: unknown) => value is Addon;
  readonly failWith: FailWith<Failure>;
}

const exportsOf = (value: unknown): string =>
  pipe(
    Option.liftPredicate(value, Predicate.isObject),
    Option.match({
      onNone: () => `it is ${typeof value}`,
      onSome: (found) => `it exports ${Arr.join(Rec.keys(found), ", ")}`,
    }),
  );

export const loadAddon = <Addon, Failure>({
  packageName,
  binary,
  from,
  isAddon,
  failWith,
}: AddonSource<Addon, Failure>): Effect.Effect<Addon, Failure> => {
  const requireFrom = createRequire(from);
  const loadFrom = (specifier: string): Effect.Effect<unknown, Failure> =>
    Effect.try({
      try: (): unknown => requireFrom(specifier),
      catch: failWith(`could not load ${specifier}`),
    });
  return loadFrom(`${packageName}/native/${addonFileOf(binary)}`).pipe(
    Effect.catchCause(() => loadFrom(`${packageName}-${platformTarget()}`)),
    Effect.filterOrFail(isAddon, (found) =>
      failWith(`no ${binary} addon for ${platformTarget()}`)(exportsOf(found)),
    ),
  );
};

export interface AddonCall<Addon extends Traced, Result, Failure> {
  readonly addon: Effect.Effect<Addon, Failure>;
  readonly name: string;
  readonly files: number;
  readonly call: (addon: Addon) => Result;
  readonly failWith: FailWith<Failure>;
}

export const callAddon = <Addon extends Traced, Result, Failure>({
  addon,
  name,
  files,
  call,
  failWith,
}: AddonCall<Addon, Result, Failure>): Effect.Effect<Result, Failure> =>
  addon.pipe(
    Effect.flatMap((loaded) =>
      Effect.try({ try: () => call(loaded), catch: failWith(`${name} could not lint`) }).pipe(
        withSpans(loaded),
      ),
    ),
    Effect.withSpan(`${name}.native`, { attributes: { [`${name}.files`]: files } }),
  );
