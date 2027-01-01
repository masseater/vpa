import { Array as Arr, Effect, Option, Path, String as Str, pipe } from "effect";
import { Command } from "effect/cli";

import { registeredTools } from "./define-tool/index.ts";
import type { InstallServices, LoadedConfig } from "./define-tool/index.ts";
import { checksFailed, failWithAll } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import { loadConfig } from "./load-settings/index.ts";

/** @hime5 vpa.install.install-step */
interface InstallStep {
  readonly name: string;
  readonly install: (
    root: string,
    config: LoadedConfig,
  ) => Effect.Effect<void, ToolError, InstallServices>;
}

const installStepsOf = (): readonly InstallStep[] =>
  pipe(
    registeredTools(),
    Arr.flatMap(({ name, install }) =>
      pipe(
        install,
        Option.map((run) => ({ name, install: run })),
        Option.toArray,
      ),
    ),
  );

const installEach = (
  root: string,
  config: LoadedConfig,
  steps: readonly InstallStep[],
): Effect.Effect<void, ToolError, InstallServices> =>
  Effect.gen(function* each() {
    const [, failures] = yield* Effect.partition(
      steps,
      ({ name, install }) =>
        install(root, config).pipe(
          Effect.catchDefect((defect) => Effect.fail({ message: String(defect) })),
          Effect.mapError(({ message }) => `${name}: ${Str.replaceAll("\n", "\n  ")(message)}`),
        ),
      { concurrency: 1 },
    );
    yield* failWithAll(failures);
  });

/** @stability experimental */
export const installIn = (root: string): Effect.Effect<void, ToolError, InstallServices> =>
  Effect.gen(function* all() {
    const config = yield* loadConfig(root);
    yield* Arr.match(installStepsOf(), {
      onEmpty: () =>
        Effect.fail(checksFailed("vite.config.ts が import した道具に導入を持つものが無い")),
      onNonEmpty: (found) => installEach(root, config, found),
    });
  });

/** @stability experimental */
export const installAll: Effect.Effect<void, ToolError, InstallServices> = Path.Path.pipe(
  Effect.flatMap((path) => installIn(path.resolve("."))),
);

/** @hime5 vpa.install.install-command */
const install = Command.make("install", {}, () => installAll).pipe(
  Command.withDescription("Runs the install of every tool that vite.config.ts imports"),
);

/**
 * @hime5 vpa.install.command
 * @internal
 */
export const command = Command.make("vpa").pipe(
  Command.withDescription("Installs what the tools in vite.config.ts need"),
  Command.withSubcommands([install]),
);
