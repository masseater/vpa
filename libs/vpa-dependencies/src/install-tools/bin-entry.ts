import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { groupOf } from "@r_masseater/quinvaro";
import { Effect, FileSystem, Path } from "effect";
import type { Option } from "effect";

import { OS } from "#/operating-system.ts";

/** @hime5 vpa-dependencies.bin-entry.launcher */
const LAUNCHER = /^@goto no-such-label 2>NUL \|\| "(?<target>[^"]+)" %\*\r\n$/u;

/** @internal */
export const launcherOf = (target: string): string =>
  `@goto no-such-label 2>NUL || "${target}" %*\r\n`;

/** @internal */
export const binDirectory = (root: string): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => path.join(root, NODE_MODULES_DIRECTORY, ".bin")));

/** @internal */
export const entryNameOf = (name: string): string => {
  if (process.platform === OS.win32) {
    return `${name}.cmd`;
  }
  return name;
};

/** @internal */
export const targetOf = Effect.fn(function* targetOf(
  entry: string,
): Effect.fn.Return<Option.Option<string>, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  if (process.platform !== OS.win32) {
    return yield* fs.readLink(entry).pipe(Effect.tapError(Effect.logDebug), Effect.option);
  }
  const text = yield* fs.readFileString(entry).pipe(
    Effect.tapError(Effect.logDebug),
    Effect.orElseSucceed(() => ""),
  );
  return groupOf("target")(LAUNCHER.exec(text));
});
