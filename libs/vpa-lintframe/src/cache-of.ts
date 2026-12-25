import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

import { addonFiles } from "./addon/index.ts";
import { openCache } from "./cache.ts";
import type { FileCheck } from "./file-check.ts";

/** @internal */
export const cacheOf = <Rule, Own>({
  context,
  prepared,
}: FileCheck<Rule, Own>): ReturnType<typeof openCache> => {
  if (context.linked === true) {
    return Effect.succeedNone;
  }
  return openCache({
    root: context.root,
    key: context.key,
    identity: [manifest.version, process.versions, prepared.folded.own],
    sources: [...context.configFiles, ...addonFiles(prepared.plugins)],
  });
};
