import { Array as Arr, Effect, Option, Path, pipe } from "effect";
import { Command } from "effect/cli";

import { checksFailed } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import { loadConfig } from "./load-settings.ts";
import { registeredTools } from "./tool.ts";
import type { InstallServices, LoadedConfig, RegisteredTool } from "./tool.ts";

/** @hime5 vpa.install.installer */
interface Installer {
  readonly tool: RegisteredTool;
  readonly install: (
    root: string,
    config: LoadedConfig,
  ) => Effect.Effect<void, ToolError, InstallServices>;
}

const installersOf = (): readonly Installer[] =>
  pipe(
    registeredTools(),
    Arr.flatMap((tool) =>
      pipe(
        tool.install,
        Option.map((install) => ({ tool, install })),
        Option.toArray,
      ),
    ),
  );

const together = (failures: Arr.NonEmptyReadonlyArray<ToolError>): ToolError =>
  Arr.match(Arr.tailNonEmpty(failures), {
    onEmpty: () => Arr.headNonEmpty(failures),
    onNonEmpty: () =>
      checksFailed(
        pipe(
          failures,
          Arr.map(({ message }) => message),
          Arr.join("\n"),
        ),
      ),
  });

const installEach = (
  root: string,
  config: LoadedConfig,
  installers: readonly Installer[],
): Effect.Effect<void, ToolError, InstallServices> =>
  Effect.gen(function* each() {
    const [, failures] = yield* Effect.partition(
      installers,
      ({ install }) => install(root, config),
      { concurrency: 1 },
    );
    yield* Arr.match(failures, {
      onEmpty: () => Effect.void,
      onNonEmpty: (found) => Effect.fail(together(found)),
    });
  });

/** @stability experimental */
export const installIn = (root: string): Effect.Effect<void, ToolError, InstallServices> =>
  Effect.gen(function* all() {
    const config = yield* loadConfig(root);
    yield* Arr.match(installersOf(), {
      onEmpty: () =>
        Effect.fail(checksFailed("vpa: vite.config.ts が import した道具に導入を持つものが無い")),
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
