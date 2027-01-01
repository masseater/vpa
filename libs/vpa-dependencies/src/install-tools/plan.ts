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
  readonly sha256: Option.Option<string>;
  readonly bins: readonly string[];
}

/**
 * @hime5 vpa-dependencies.plan.tool
 * @internal
 */
export type Tool = readonly [string, Settings[string]];

/** @hime5 vpa-dependencies.plan.plan-of-one */
type PlanOfOne = Effect.Effect<Option.Option<Planned>, VpaError>;

/** @hime5 vpa-dependencies.plan.owner-separator */
const SEPARATOR = "/";

/**
 * @hime5 vpa-dependencies.plan.version-placeholder
 * @internal
 */
export const PLACEHOLDER = "{version}";

/** @hime5 vpa-dependencies.plan.data-first-arity */
const DATA_FIRST_ARITY = 2;

const withVersion =
  (version: string) =>
  (template: string): string =>
    Str.replaceAll(PLACEHOLDER, version)(template);

/** @internal */
export const releaseBase = (name: string, version: string): string =>
  `https://github.com/${name}/releases/download/v${version}`;

/** @internal */
export const archiveDirectory = ({
  version,
  platform,
}: Pick<Planned, "platform" | "version">): string => `${version}-${platform}`;

const defaultBase = (name: string): Option.Option<string> =>
  Option.liftPredicate(releaseBase(name, PLACEHOLDER), () => Str.includes(SEPARATOR)(name));

/** @internal */
export const baseOf = ([name, { base }]: Tool): Option.Option<string> =>
  Option.orElse(Option.fromNullishOr(base), () => defaultBase(name));

const refused = (name: string, reason: string): Effect.Effect<never, VpaError> =>
  Effect.fail(checksFailed(`vite.config "dependencies": ${name} ${reason}`));

const binsOf = (name: string, bin: readonly string[] | undefined): readonly string[] =>
  Option.getOrElse(Option.fromNullishOr(bin), () => [
    pipe(
      Str.split(SEPARATOR)(name),
      Arr.last,
      Option.getOrElse(() => name),
    ),
  ]);

const planFrom =
  (platform: string, [name, { version, bin, sha256 }]: Tool) =>
  (url: Option.Option<string>): PlanOfOne => {
    const values = Option.fromNullishOr(sha256);
    const value = pipe(values, Option.flatMap(Rec.get(platform)));
    if (Option.isSome(values) && Option.isNone(value)) {
      return refused(
        name,
        `has no "sha256" for ${platform}; write it, or leave the platform out with "assets"`,
      );
    }
    return Effect.succeedSome({
      name,
      version,
      platform,
      url,
      sha256: value,
      bins: binsOf(name, bin),
    });
  };

const planListed = (platform: string, tool: Tool): PlanOfOne => {
  const [name, { base }] = tool;
  if (Option.isSome(Option.fromNullishOr(base)) || !Str.includes(SEPARATOR)(name)) {
    return refused(name, 'needs "assets", because only a GitHub release lists its assets');
  }
  return planFrom(platform, tool)(Option.none());
};

const planFixed =
  (platform: string, tool: Tool) =>
  (file: string): PlanOfOne => {
    const [name, { version }] = tool;
    const base = baseOf(tool);
    if (Option.isNone(base)) {
      return refused(name, 'needs a "base" URL');
    }
    const url = withVersion(version)(`${base.value}/${file}`);
    return planFrom(platform, tool)(Option.some(url));
  };

const platformsNamedOnce = ({ assets, sha256 }: Settings[string]): readonly string[] =>
  pipe(
    Option.all([Option.fromNullishOr(assets), Option.fromNullishOr(sha256)]),
    Option.map(([files, values]) => [Rec.keys(files), Rec.keys(values)] as const),
    Option.map(([files, values]) => [
      ...Arr.difference(files, values),
      ...Arr.difference(values, files),
    ]),
    Option.getOrElse(() => []),
  );

const planOne =
  (platform: string) =>
  (tool: Tool): PlanOfOne => {
    const [name, source] = tool;
    const once = platformsNamedOnce(source);
    if (Arr.isReadonlyArrayNonEmpty(once)) {
      return refused(name, `names ${Arr.join(once, ", ")} in only one of "assets" and "sha256"`);
    }
    const assets = Option.fromNullishOr(source.assets);
    if (Option.isNone(assets)) {
      return planListed(platform, tool);
    }
    const file = Rec.get(assets.value, platform);
    return Option.match(file, {
      onNone: () => Effect.succeedNone,
      onSome: planFixed(platform, tool),
    });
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
  (platform: string): (settings: Settings) => Effect.Effect<readonly Planned[], VpaError>;
  (settings: Settings, platform: string): Effect.Effect<readonly Planned[], VpaError>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (settings: Settings, platform: string): Effect.Effect<readonly Planned[], VpaError> =>
    pipe(
      Rec.toEntries(settings),
      Effect.forEach(planOne(platform), { concurrency: 1 }),
      Effect.map(Arr.getSomes),
      Effect.flatMap(withoutClash),
    ),
);
