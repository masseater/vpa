import type { defineInstaller } from "@r_masseater/vpa";
import { Console, Effect, Option } from "effect";

import type { Settings } from "./settings.ts";
import { writeGitHooks } from "./write-git-hooks/index.ts";

type InstallRun = Parameters<typeof defineInstaller<string, Settings, unknown>>[0]["install"];

/** @hime5 vpa-git-hooks.install.nothing-written */
const NOTHING_WRITTEN = 0;

/** @internal */
export const install: InstallRun = ({ root, settings }) =>
  writeGitHooks(root, settings).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Console.log("No git hooks written: .vite-hooks does not exist. vp config creates it."),
        onSome: (count) =>
          Effect.when(
            Console.log(`Linked ${String(count)} git hooks into .vite-hooks`),
            Effect.succeed(count > NOTHING_WRITTEN),
          ),
      }),
    ),
    Effect.asVoid,
  );
