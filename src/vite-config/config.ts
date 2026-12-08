import { resolvedViteConfig } from "@r_masseater/node-repo/vite-config";
import { Effect, FileSystem, Function as Fn, Option, Path, Array as Arr, pipe } from "effect";

import { attempt } from "#/attempt.ts";
import type { ToolSection, ToolSections } from "#/config/index.ts";
import { configMissing } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

/** @internal */
export type FileServices = FileSystem.FileSystem | Path.Path;

/** @hime5 vite-plus-adopt.vite-config.config-files Config file names checked in a root, in order of preference. */
const CONFIG_FILES = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"];

const findConfigFile = (root: string): Effect.Effect<string, VpToolsError, FileServices> =>
  Effect.gen(function* find() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const existing = yield* pipe(
      CONFIG_FILES,
      Arr.map((name) => path.join(root, name)),
      Effect.filter((file) => fs.exists(file).pipe(Effect.orElseSucceed(() => false))),
    );
    return yield* Effect.fromOption(Arr.head(existing)).pipe(
      Effect.mapError(() => configMissing(`No vite.config file in ${root}`)),
    );
  });

/** @internal */
export const loadViteConfig = (
  root: string,
): Effect.Effect<ToolSections, VpToolsError, FileServices> =>
  findConfigFile(root).pipe(
    Effect.flatMap((file) => attempt("vite.config")(() => resolvedViteConfig(file))),
  );

const requireSection =
  <Key extends ToolSection>(key: Key) =>
  (config: ToolSections): Effect.Effect<NonNullable<ToolSections[Key]>, VpToolsError> =>
    Effect.fromOption(Option.fromNullishOr(config[key])).pipe(
      Effect.mapError(() => configMissing(`vite.config has no "${key}" section`)),
    );

/** @hime5 vite-plus-adopt.vite-config.data-first-arity Argument count at which section loading is called data first rather than curried. */
const DATA_FIRST_ARITY = 2;

/** @internal */
export const loadSection: {
  <Key extends ToolSection>(
    key: Key,
  ): (root: string) => Effect.Effect<NonNullable<ToolSections[Key]>, VpToolsError, FileServices>;
  <Key extends ToolSection>(
    root: string,
    key: Key,
  ): Effect.Effect<NonNullable<ToolSections[Key]>, VpToolsError, FileServices>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  <Key extends ToolSection>(
    root: string,
    key: Key,
  ): Effect.Effect<NonNullable<ToolSections[Key]>, VpToolsError, FileServices> =>
    loadViteConfig(root).pipe(Effect.flatMap(requireSection(key))),
);
