import { Effect, Option } from "effect";
import { loadUserConfig } from "vite-plus/config";

import { attempt } from "./attempt.ts";
import { configMissing } from "./errors.ts";
import type { VpaError } from "./errors.ts";
import type { LoadedConfig } from "./tool.ts";

/** @stability experimental */
export const loadConfig = (root: string): Effect.Effect<LoadedConfig, VpaError> =>
  attempt("vite.config")(() => loadUserConfig({ cwd: root })).pipe(
    Effect.map(Option.fromUndefinedOr),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(configMissing(`${root} に vite.config が無い`)),
        onSome: ({ config, dependencies }): Effect.Effect<LoadedConfig> =>
          Effect.succeed({ values: { ...config }, files: dependencies }),
      }),
    ),
  );
