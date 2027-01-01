import type { installAll, defineTool } from "@r_masseater/vpa";
import { Effect, Option, pipe } from "effect";

import { addonFiles } from "#/addon/index.ts";
import type { FileCheck, ListedCheck } from "#/lint-file/index.ts";
import type { Files, Repository } from "#/watch-files/index.ts";
import { listedIn } from "#/watch-files/index.ts";
import manifest from "#package.json" with { type: "json" };

import { openCache } from "./cache.ts";
import type { Cache } from "./cache.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/**
 * @hime5 vpa-lintframe.known.known
 * @internal
 */
export interface Known {
  readonly cache: Cache;
  readonly repository: Repository;
}

const cacheOf = <Rule, Own>({
  context,
  prepared,
}: FileCheck<Rule, Own>): ReturnType<typeof openCache> => {
  if (context.linked === true) {
    return Effect.succeedNone;
  }
  return openCache({
    root: context.root,
    key: context.key,
    identity: [manifest.version, process.versions, prepared.own],
    sources: [...context.configFiles, ...addonFiles(prepared.plugins)],
  });
};

/** @internal */
export const knownBefore = <Rule, Own>(
  check: ListedCheck<Rule, Own>,
): Effect.Effect<Option.Option<Known>, ToolError, Files | ToolServices> =>
  Effect.gen(function* known() {
    const opened = yield* cacheOf(check);
    const entries = yield* check.all.listing;
    const { root } = check.context;
    return pipe(
      opened,
      Option.map((cache) => ({ cache, repository: { root, listed: listedIn(entries) } })),
    );
  });
