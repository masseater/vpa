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

/**
 * One tool to install on a platform: its version, the download URL when fixed by config, and the
 * executables it provides.
 * @internal
 */
export interface Planned {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
  readonly url: Option.Option<string>;
  readonly bins: readonly string[];
}

/**
 * Slash between a GitHub owner and repository in a tool name, which also marks a tool as hosted on
 * GitHub.
 * @hime5 vite-plus-adopt.plan.owner-separator
 */
const SEPARATOR = "/";

/**
 * Token in a configured base URL or asset file that the tool version replaces.
 * @hime5 vite-plus-adopt.plan.version-placeholder
 */
const PLACEHOLDER = "{version}";

/**
 * Argument count at which the tool planner is called with the section first instead of curried.
 * @hime5 vite-plus-adopt.plan.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Fills the version into every placeholder of a URL template. */
const withVersion =
  (version: string) =>
  (template: string): string =>
    Str.replaceAll(PLACEHOLDER, version)(template);

/**
 * Download URL prefix of a GitHub release for a repository and version.
 * @internal
 */
export const releaseBase = (name: string, version: string): string =>
  `https://github.com/${name}/releases/download/v${version}`;

/**
 * Falls back to the GitHub release download prefix for tools named as owner and repository, leaving
 * the version placeholder in place.
 */
const defaultBase = (name: string): Option.Option<string> =>
  Option.liftPredicate(releaseBase(name, PLACEHOLDER), () => Str.includes(SEPARATOR)(name));

/** Executables a tool provides: the configured list, or the repository name alone. */
const binsOf = (name: string, bin: readonly string[] | undefined): readonly string[] =>
  Option.getOrElse(Option.fromNullishOr(bin), () => [
    pipe(
      Str.split(SEPARATOR)(name),
      Arr.last,
      Option.getOrElse(() => name),
    ),
  ]);

/**
 * Plans a tool whose asset is chosen later from its GitHub release listing, failing when the tool
 * is not on GitHub or sets its own base URL.
 */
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

/**
 * Plans a tool whose asset file for the platform is given in config, building its download URL from
 * the configured or GitHub base.
 */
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

/**
 * Plans one configured tool for a platform, skipping it when its fixed asset list has no file for
 * that platform.
 */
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

/**
 * Turns the tools section of vite.config into the installs needed on a platform, failing on entries
 * that cannot be downloaded.
 * @internal
 */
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
