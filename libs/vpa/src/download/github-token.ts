import { Config, Effect, Option, Redacted, String as Str } from "effect";

/** @hime5 vpa.github-token.names */
const NAMES = ["GITHUB_TOKEN", "GH_TOKEN"];

const tokenIn = (name: string): Effect.Effect<Option.Option<Redacted.Redacted>> =>
  Config.option(Config.Redacted(name)).pipe(
    Effect.map(Option.filter((token) => token.pipe(Redacted.value, Str.isNonEmpty))),
    Effect.orElseSucceed(Option.none),
  );

/** @stability experimental */
export const githubToken: Effect.Effect<Option.Option<Redacted.Redacted>> = Effect.forEach(
  NAMES,
  tokenIn,
  { concurrency: 1 },
).pipe(Effect.map(Option.firstSomeOf));
