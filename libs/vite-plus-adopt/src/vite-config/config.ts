import { resolvedViteConfigIn } from "@r_masseater/node-repo/vite-config";
import { Effect, Function as Fn, Option } from "effect";
import type { FileSystem, Path } from "effect";

import type { ToolSection, ToolSections } from "#/config/index.ts";
import { configMissing, toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

/**
 * @hime5 vite-plus-adopt.vite-config.file-services
 * @internal
 */
export type FileServices = FileSystem.FileSystem | Path.Path;

/** @internal */
export const loadViteConfig = (
  root: string,
): Effect.Effect<ToolSections, VpToolsError, FileServices> =>
  resolvedViteConfigIn(root).pipe(
    Effect.mapError(toolFailed("vite.config")),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(configMissing(`No vite.config file in ${root}`)),
        onSome: (config) => Effect.succeed(config),
      }),
    ),
  );

const requireSection =
  <Key extends ToolSection>(key: Key) =>
  (config: ToolSections): Effect.Effect<NonNullable<ToolSections[Key]>, VpToolsError> =>
    Effect.fromOption(Option.fromNullishOr(config[key])).pipe(
      Effect.mapError(() => configMissing(`vite.config has no "${key}" section`)),
    );

/** @hime5 vite-plus-adopt.vite-config.data-first-arity */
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
