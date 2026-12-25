import { checksFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Function as Fn,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import type { Settings } from "#/settings.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-dependencies.plan.planned
 * @internal
 */
export interface Planned {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
  readonly url: Option.Option<string>;
  readonly bins: readonly string[];
}

/** @hime5 vpa-dependencies.plan.owner-separator */
const SEPARATOR = "/";

/** @hime5 vpa-dependencies.plan.version-placeholder */
const PLACEHOLDER = "{version}";

/** @hime5 vpa-dependencies.plan.data-first-arity */
const DATA_FIRST_ARITY = 2;

const withVersion =
  (version: string) =>
  (template: string): string =>
    Str.replaceAll(PLACEHOLDER, version)(template);

/** @internal */
export const releaseBase = (name: string, version: string): string =>
  `https://github.com/${name}/releases/download/v${version}`;

const defaultBase = (name: string): Option.Option<string> =>
  Option.liftPredicate(releaseBase(name, PLACEHOLDER), () => Str.includes(SEPARATOR)(name));

const binsOf = (name: string, bin: readonly string[] | undefined): readonly string[] =>
  Option.getOrElse(Option.fromNullishOr(bin), () => [
    pipe(
      Str.split(SEPARATOR)(name),
      Arr.last,
      Option.getOrElse(() => name),
    ),
  ]);

const planListed = (
  platform: string,
  name: string,
  source: Settings[string],
): Effect.Effect<Option.Option<Planned>, VpaError> => {
  if (Option.isSome(Option.fromNullishOr(source.base)) || !Str.includes(SEPARATOR)(name)) {
    return Effect.fail(
      checksFailed(
        `vite.config "dependencies": ${name} needs "assets", because only a GitHub release lists its assets`,
      ),
    );
  }
  return Effect.succeedSome({
    name,
    version: source.version,
    platform,
    url: Option.none(),
    bins: binsOf(name, source.bin),
  });
};

const planFixed =
  (platform: string, name: string, source: Settings[string]) =>
  (file: string): Effect.Effect<Option.Option<Planned>, VpaError> => {
    const base = Option.orElse(Option.fromNullishOr(source.base), () => defaultBase(name));
    if (Option.isNone(base)) {
      return Effect.fail(checksFailed(`vite.config "dependencies": ${name} needs a "base" URL`));
    }
    const render = withVersion(source.version);
    return Effect.succeedSome({
      name,
      version: source.version,
      platform,
      url: Option.some(`${render(base.value)}/${render(file)}`),
      bins: binsOf(name, source.bin),
    });
  };

const planOne =
  (platform: string) =>
  ([name, source]: readonly [string, Settings[string]]): Effect.Effect<
    Option.Option<Planned>,
    VpaError
  > => {
    const assets = Option.fromNullishOr(source.assets);
    if (Option.isNone(assets)) {
      return planListed(platform, name, source);
    }
    const file = Rec.get(assets.value, platform);
    if (Option.isNone(file)) {
      return Effect.succeedNone;
    }
    return planFixed(platform, name, source)(file.value);
  };

const namesOf = ({ name, bins }: Planned): readonly (readonly [string, string])[] =>
  pipe(
    bins,
    Arr.map(Str.toLowerCase),
    Arr.dedupe,
    Arr.map((bin) => [bin, name] as const),
  );

const withoutClash = (planned: readonly Planned[]): Effect.Effect<readonly Planned[], VpaError> =>
  pipe(
    planned,
    Arr.flatMap(namesOf),
    Arr.groupBy(([bin]) => bin),
    Rec.toEntries,
    Arr.findFirst(([, claims]) => Arr.isReadonlyArrayNonEmpty(Arr.tailNonEmpty(claims))),
    Option.match({
      onNone: () => Effect.succeed(planned),
      onSome: ([bin, claims]) => {
        const tools = pipe(
          claims,
          Arr.map(([, name]) => name),
          Arr.join(" and "),
        );
        return Effect.fail(
          checksFailed(
            `vite.config "dependencies": ${tools} both link ${bin} into node_modules/.bin; leave it out of the "bin" of all but one`,
          ),
        );
      },
    }),
  );

/** @internal */
export const planTools: {
  (platform: string): (section: Settings) => Effect.Effect<readonly Planned[], VpaError>;
  (section: Settings, platform: string): Effect.Effect<readonly Planned[], VpaError>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (section: Settings, platform: string): Effect.Effect<readonly Planned[], VpaError> =>
    pipe(
      Rec.toEntries(section),
      Effect.forEach(planOne(platform), { concurrency: 1 }),
      Effect.map(Arr.getSomes),
      Effect.flatMap(withoutClash),
    ),
);
