import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

import { Array as Arr, Effect, String as Str, pipe } from "effect";

/** @hime5 vpa-lintframe.loaded-modules.file-scheme */
const FILE_SCHEME = "file:";

/** @hime5 vpa-lintframe.loaded-modules.packages */
const PACKAGES = "/node_modules/";

/** @hime5 vpa-lintframe.loaded-modules.loaded */
const loaded = new Set<string>();

const isOfRepository = (url: string): boolean =>
  Str.startsWith(FILE_SCHEME)(url) && !Str.includes(PACKAGES)(url);

/** @hime5 vpa-lintframe.loaded-modules.hooks */
const hooksOn = Effect.sync(() =>
  registerHooks({
    load: (url, context, nextLoad) => {
      loaded.add(url);
      return nextLoad(url, context);
    },
  }),
);

/** @internal */
export const recordingModules = <Value, Failure, Services>(
  check: Effect.Effect<Value, Failure, Services>,
): Effect.Effect<Value, Failure, Services> =>
  Effect.acquireUseRelease(
    hooksOn,
    () => check,
    (registered) =>
      Effect.sync(() => {
        registered.deregister();
      }),
  );

/** @internal */
export const loadedModules = (): readonly string[] =>
  pipe(
    Arr.fromIterable(loaded),
    Arr.filter(isOfRepository),
    Arr.map((url) => fileURLToPath(url)),
    Arr.dedupe,
  );
