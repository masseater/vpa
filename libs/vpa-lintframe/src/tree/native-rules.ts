import { toolFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Option, Path, pipe } from "effect";

import { checkNative } from "#/addon/index.ts";
import type { NativeRule } from "#/addon/index.ts";
import type { ActiveRule } from "#/resolve-rules/index.ts";
import type { Finding, ToolError, ToolServices } from "#/tool-types.ts";

import type { TreeFile } from "./reader.ts";

/** @hime5 vpa-lintframe.tree.native-rules.given */
interface Given {
  readonly path: string;
  readonly text: string;
}

/** @hime5 vpa-lintframe.tree.native-rules.asked */
interface Asked {
  readonly root: string;
  readonly paths: readonly string[];
  readonly read: readonly TreeFile[];
}

const textOf = (root: string): ((path: string) => Effect.Effect<Given, ToolError, ToolServices>) =>
  Effect.fn(
    function* readText(path: string) {
      const fs = yield* FileSystem.FileSystem;
      const { join } = yield* Path.Path;
      return { path, text: yield* fs.readFileString(join(root, path)) };
    },
    (effect, path: string) => effect.pipe(Effect.mapError(toolFailed(path))),
  );

const givenOf = ({ path, written, problem }: TreeFile): Option.Option<Given> =>
  pipe(
    Option.some({ path, text: written }),
    Option.filter(() => Option.isNone(problem)),
  );

/** @internal */
export const nativeFindings =
  ({ root, paths, read }: Asked) =>
  (
    rules: readonly ActiveRule<NativeRule>[],
  ): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Arr.match(rules, {
      onEmpty: () => Effect.succeed([]),
      onNonEmpty: Effect.fn(function* onNonEmpty(asked) {
        const known = new Set(
          pipe(
            read,
            Arr.map(({ path }) => path),
          ),
        );
        const unread = pipe(
          paths,
          Arr.filter((path) => !known.has(path)),
        );
        const texts = yield* Effect.forEach(unread, textOf(root), { concurrency: "unbounded" });
        const files = [...pipe(read, Arr.map(givenOf), Arr.getSomes), ...texts];
        const { findings } = yield* checkNative({ root, files, read: {} })(asked);
        return findings;
      }),
    });
