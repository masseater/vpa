import { runMain } from "@r_masseater/node-repo/node-main";
import { Array as Arr, Effect, Option, Path, pipe } from "effect";
import { Command } from "effect/cli";

import { checksFailed } from "./errors.ts";
import { loadConfig } from "./load-settings.ts";
import { registeredTools } from "./tool.ts";
import type { InstallServices, LoadedConfig, RegisteredTool, ToolError } from "./tool.ts";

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

/** @stability experimental */
export const installIn = (root: string): Effect.Effect<void, ToolError, InstallServices> =>
  Effect.gen(function* all() {
    const config = yield* loadConfig(root);
    const installers = installersOf();
    yield* Arr.match(installers, {
      onEmpty: () =>
        Effect.fail(checksFailed("vpa: vite.config.ts が import した道具に導入を持つものが無い")),
      onNonEmpty: (found) =>
        Effect.forEach(found, ({ install }) => install(root, config), {
          concurrency: 1,
          discard: true,
        }),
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

/** @stability experimental */
export const runVpa = (version: string): void => {
  const vpa = Command.make("vpa").pipe(
    Command.withDescription("Installs what the tools in vite.config.ts need"),
    Command.withSubcommands([install]),
  );
  vpa.pipe(Command.run({ version }), runMain("vpa"));
};
