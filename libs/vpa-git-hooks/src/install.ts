import type { defineTool } from "@r_masseater/vpa";
import { Console, Effect } from "effect";

import type { Settings } from "./settings.ts";
import { writeGitHooks } from "./write-git-hooks/index.ts";

type InstallRun = NonNullable<
  Parameters<typeof defineTool<string, Settings, unknown>>[0]["install"]
>;

/** @hime5 vpa-git-hooks.install.none */
const NONE = 0;

/** @internal */
export const install: InstallRun = ({ root, settings }) =>
  writeGitHooks(root, settings).pipe(
    Effect.flatMap((count) =>
      Effect.when(
        Console.log(`Linked ${String(count)} git hooks into .vite-hooks`),
        Effect.succeed(count > NONE),
      ),
    ),
    Effect.asVoid,
  );
