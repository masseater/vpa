import { createRequire } from "node:module";

import { packageJsonAbove } from "@r_masseater/pnpm-files/node";
import { checksFailed, toolFailed } from "@r_masseater/vpa";
import { Effect, FileSystem, Path, Schema } from "effect";

import type { ToolError } from "#/tool-types.ts";

import { fileAmong } from "./file-among.ts";
import { addonFileOf, platformTarget } from "./target.ts";

/** @hime5 vpa-lintframe.addon.prebuilt.package-name */
const PackageNameSchema = Schema.fromJsonString(Schema.Struct({ name: Schema.String }));

/** @internal */
export const prebuiltOf: (
  module: string,
) => Effect.Effect<string, ToolError, FileSystem.FileSystem | Path.Path> = Effect.fn(
  function* prebuiltOf(
    module: string,
  ): Effect.fn.Return<string, ToolError, FileSystem.FileSystem | Path.Path> {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const found = yield* Effect.fromOption(packageJsonAbove(path.dirname(module))).pipe(
      Effect.mapError(() => checksFailed(`${module} の上に package.json が無い`)),
    );
    const { name } = yield* fs
      .readFileString(found)
      .pipe(
        Effect.flatMap(Schema.decodeEffect(PackageNameSchema)),
        Effect.mapError(toolFailed(found)),
      );
    const packageDir = path.dirname(found);
    const addon = addonFileOf(path.basename(packageDir));
    return yield* fileAmong(
      [
        path.join(packageDir, "native", addon),
        path.join(packageDir, "native", "release", addon),
        `${name}-${platformTarget()}`,
      ],
      createRequire(module).resolve,
    );
  },
);
