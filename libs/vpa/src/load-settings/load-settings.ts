import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { loadUserConfig } from "vite-plus/config";

import { attempt } from "#/attempt.ts";
import { isInstalled } from "#/define-tool/index.ts";
import type { LoadedConfig } from "#/define-tool/index.ts";
import { configMissing } from "#/errors.ts";
import type { VpaError } from "#/errors.ts";

import { requesting } from "./requested-key.ts";

type Loaded = NonNullable<Awaited<ReturnType<typeof loadUserConfig>>>;

/** @hime5 vpa.load-settings.file-scheme */
const FILE_SCHEME = "file:";

/** @hime5 vpa.load-settings.ran-modules */
const ranModules = new Set<string>();

/** @hime5 vpa.load-settings.recording-modules */
const recordingModules = Effect.acquireRelease(
  Effect.sync(() =>
    registerHooks({
      load: (url, context, nextLoad) => {
        ranModules.add(url);
        return nextLoad(url, context);
      },
    }),
  ),
  (hooks) =>
    Effect.sync(() => {
      hooks.deregister();
    }),
);

const filesOf = ({ path, dependencies }: Loaded): readonly string[] => {
  const name = Arr.lastNonEmpty(Str.split(pathToFileURL(path).href, "/"));
  const isBundle = Str.includes(`/${name}.`);
  return pipe(
    dependencies,
    Arr.map((file) => pathToFileURL(file).href),
    Arr.appendAll(ranModules),
    Arr.filter((url) => Str.startsWith(FILE_SCHEME)(url) && !isInstalled(url) && !isBundle(url)),
    Arr.map((url) => fileURLToPath(url)),
    Arr.dedupe,
  );
};

/** @stability experimental */
export const loadConfig = (root: string, key?: string): Effect.Effect<LoadedConfig, VpaError> =>
  recordingModules.pipe(
    Effect.andThen(attempt("vite.config")(() => import("vite-plus/config"))),
    Effect.flatMap(({ loadUserConfig }) =>
      attempt("vite.config")(() =>
        requesting(Option.fromUndefinedOr(key), () => loadUserConfig({ cwd: root })),
      ),
    ),
    Effect.scoped,
    Effect.map(Option.fromUndefinedOr),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(configMissing(`${root} に vite.config が無い`)),
        onSome: (loaded): Effect.Effect<LoadedConfig> =>
          Effect.succeed({ values: { ...loaded.config }, files: filesOf(loaded) }),
      }),
    ),
  );
