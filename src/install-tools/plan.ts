import {
  Array as Arr,
  Effect,
  Function as Fn,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import type { ToolsSection } from "#/config/index.ts";
import { checksFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

/** @internal */
export interface Planned {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
  readonly url: Option.Option<string>;
  readonly bins: readonly string[];
}

/** @hime5 vite-plus-adopt.plan.owner-separator Slash between a GitHub owner and repository in a tool name, which also marks a tool as hosted on GitHub. */
const SEPARATOR = "/";

/** @hime5 vite-plus-adopt.plan.version-placeholder Token in a configured base URL or asset file that the tool version replaces. */
const PLACEHOLDER = "{version}";

/** @hime5 vite-plus-adopt.plan.data-first-arity Argument count at which the tool planner is called with the section first instead of curried. */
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
  source: ToolsSection[string],
): Effect.Effect<Option.Option<Planned>, VpToolsError> => {
  if (Option.isSome(Option.fromNullishOr(source.base)) || !Str.includes(SEPARATOR)(name)) {
    return Effect.fail(
      checksFailed(
        `vite.config "tools": ${name} needs "assets", because only a GitHub release lists its assets`,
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
  (platform: string, name: string, source: ToolsSection[string]) =>
  (file: string): Effect.Effect<Option.Option<Planned>, VpToolsError> => {
    const base = Option.orElse(Option.fromNullishOr(source.base), () => defaultBase(name));
    if (Option.isNone(base)) {
      return Effect.fail(checksFailed(`vite.config "tools": ${name} needs a "base" URL`));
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
  ([name, source]: readonly [string, ToolsSection[string]]): Effect.Effect<
    Option.Option<Planned>,
    VpToolsError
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

/** @internal */
export const planTools: {
  (platform: string): (section: ToolsSection) => Effect.Effect<readonly Planned[], VpToolsError>;
  (section: ToolsSection, platform: string): Effect.Effect<readonly Planned[], VpToolsError>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (section: ToolsSection, platform: string): Effect.Effect<readonly Planned[], VpToolsError> =>
    pipe(
      Rec.toEntries(section),
      Effect.forEach(planOne(platform), { concurrency: 1 }),
      Effect.map(Arr.getSomes),
    ),
);
