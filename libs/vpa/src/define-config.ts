import { Effect } from "effect";
import type { UserConfig } from "vite-plus";

/** @stability experimental */
export const defineConfig = (config: UserConfig): Promise<UserConfig> =>
  Effect.runPromise(
    Effect.promise(() => import("vite-plus")).pipe(
      Effect.map((vitePlus) => vitePlus.defineConfig(config)),
    ),
  );
