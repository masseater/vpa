import type { decodeVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Effect, Option, Order, Record as Rec, Schema, pipe } from "effect";
import type { FileSystem, Path } from "effect";
import type { Command } from "effect/cli";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import type { Outcome } from "./diagnostic.ts";
import { checksFailed } from "./errors.ts";
import type { CommandError, ToolError, VpaError } from "./errors.ts";
import { isInstalled } from "./installed.ts";
import { taskOf, unscoped } from "./task.ts";
import type { Task } from "./task.ts";

/**
 * @hime5 vpa.tool.tool-services
 * @stability experimental
 */
export type ToolServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path;

/**
 * @hime5 vpa.tool.install-services
 * @stability experimental
 */
export type InstallServices = ToolServices | HttpClient.HttpClient;

/** @stability experimental */
export interface ToolContext<Settings> {
  readonly key: string;
  readonly root: string;
  readonly configFiles: readonly string[];
  readonly settings: Settings;
  readonly arguments: readonly string[];
  readonly linked?: boolean;
}

/** @stability experimental */
export type ToolRun<Settings> = (
  context: ToolContext<Settings>,
) => Effect.Effect<Outcome, ToolError, ToolServices>;

/** @stability experimental */
export interface ToolCommand<Settings> {
  readonly description: string;
  readonly run: ToolRun<Settings>;
}

/**
 * @hime5 vpa.tool.command-line
 * @stability experimental
 */
export type ToolCommandLine = Command.Command<string, never, unknown, CommandError, ToolServices>;

/**
 * @hime5 vpa.tool.cli
 * @stability experimental
 */
export type ToolCli = (
  command: ToolCommandLine,
  commands: readonly ToolCommandLine[],
) => ToolCommandLine;

/**
 * @hime5 vpa.tool.listed-rule
 * @stability experimental
 */
export interface ListedRule {
  readonly id: string;
  readonly description: string;
  readonly files: readonly string[];
  readonly count: number;
}

/** @stability experimental */
export type ToolRules<Settings> = (
  context: ToolContext<Settings>,
) => Effect.Effect<readonly ListedRule[], ToolError, ToolServices>;

/** @stability experimental */
export type InstallRun<Settings> = (
  context: Omit<ToolContext<Settings>, "arguments">,
) => Effect.Effect<void, ToolError, InstallServices>;

/** @stability experimental */
export type PackageManifest = Pick<
  Option.Option.Value<ReturnType<typeof decodeVersionedPackageJson>>,
  "name" | "version" | "description" | "bin"
>;

/** @stability experimental */
export interface ToolDefinition<Key extends string, Settings, Encoded> {
  readonly key: Key;
  readonly manifest: PackageManifest;
  readonly module: string;
  readonly settings: Schema.Codec<Settings, Encoded>;
  readonly ownConfigFiles?: readonly string[];
  readonly ownManifestKeys?: readonly string[];
  readonly check?: ToolRun<Settings>;
  readonly rules?: ToolRules<Settings>;
  readonly commands?: Readonly<Record<string, ToolCommand<Settings>>>;
  readonly cli?: ToolCli;
  readonly install?: InstallRun<Settings>;
}

export interface Tool<Key extends string = string, Settings = unknown, Encoded = unknown> {
  readonly key: Key;
  readonly name: string;
  readonly settings: Schema.Codec<Settings, Encoded>;
  readonly task: Task;
}

/**
 * @hime5 vpa.tool.loaded-config
 * @stability experimental
 */
export interface LoadedConfig {
  readonly values: Readonly<Record<string, unknown>>;
  readonly files: readonly string[];
}

/**
 * @hime5 vpa.tool.runner
 * @stability experimental
 */
export interface Runner {
  readonly description: string;
  readonly run: (
    root: string,
    config: LoadedConfig,
    pathspecs: readonly string[],
  ) => Effect.Effect<Outcome, ToolError, ToolServices>;
}

/**
 * @internal
 * @hime5 vpa.tool.rules-lister
 */
export type RulesLister = (
  root: string,
  config: LoadedConfig,
  pathspecs: readonly string[],
) => Effect.Effect<readonly ListedRule[], ToolError, ToolServices>;

/**
 * @hime5 vpa.tool.registered-tool
 * @stability experimental
 */
export interface RegisteredTool {
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly ownConfigFiles: readonly string[];
  readonly ownManifestKeys: readonly string[];
  readonly check: Option.Option<Runner>;
  readonly rules: Option.Option<RulesLister>;
  readonly commands: Readonly<Record<string, Runner>>;
  readonly cli: Option.Option<ToolCli>;
  readonly install: Option.Option<
    (root: string, config: LoadedConfig) => Effect.Effect<void, ToolError, InstallServices>
  >;
}

declare global {
  var vpaRegisteredTools: Map<string, RegisteredTool> | undefined;
}

const registry = (): Map<string, RegisteredTool> => {
  globalThis.vpaRegisteredTools ??= new Map<string, RegisteredTool>();
  return globalThis.vpaRegisteredTools;
};

const decodeIn =
  <Key extends string, Settings, Encoded>(definition: ToolDefinition<Key, Settings, Encoded>) =>
  (config: LoadedConfig): Effect.Effect<Settings, VpaError> =>
    pipe(
      Rec.get(config.values, definition.key),
      Option.getOrElse((): unknown => ({})),
      (raw) => Schema.decodeUnknownEffect(definition.settings)(raw, { onExcessProperty: "error" }),
      Effect.mapError((issue) =>
        checksFailed(
          `${unscoped(definition.manifest.name)}: vite.config.ts の ${definition.key} の形が合わない\n  ${issue.message}`,
        ),
      ),
    );

const withContext =
  <Key extends string, Settings, Encoded>(definition: ToolDefinition<Key, Settings, Encoded>) =>
  <Found>(run: (context: ToolContext<Settings>) => Effect.Effect<Found, ToolError, ToolServices>) =>
  (
    root: string,
    config: LoadedConfig,
    pathspecs: readonly string[],
  ): Effect.Effect<Found, ToolError, ToolServices> =>
    decodeIn(definition)(config).pipe(
      Effect.flatMap((settings) =>
        run({
          key: definition.key,
          root,
          configFiles: config.files,
          settings,
          arguments: pathspecs,
          linked: !isInstalled(definition.module),
        }),
      ),
    );

const runnerOf =
  <Key extends string, Settings, Encoded>(definition: ToolDefinition<Key, Settings, Encoded>) =>
  ({ description, run }: ToolCommand<Settings>): Runner => ({
    description,
    run: withContext(definition)(run),
  });

const installerOf =
  <Key extends string, Settings, Encoded>(definition: ToolDefinition<Key, Settings, Encoded>) =>
  (install: InstallRun<Settings>) =>
  (root: string, config: LoadedConfig): Effect.Effect<void, ToolError, InstallServices> =>
    pipe(
      Rec.get(config.values, definition.key),
      Option.match({
        onNone: () =>
          Effect.fail(checksFailed(`vpa: vite.config.ts に ${definition.key} の設定が無い`)),
        onSome: () =>
          decodeIn(definition)(config).pipe(
            Effect.flatMap((settings) =>
              install({ key: definition.key, root, configFiles: config.files, settings }),
            ),
          ),
      }),
    );

const registeredOf = <Key extends string, Settings, Encoded>(
  definition: ToolDefinition<Key, Settings, Encoded>,
): RegisteredTool => ({
  key: definition.key,
  name: unscoped(definition.manifest.name),
  version: definition.manifest.version,
  description: definition.manifest.description ?? definition.key,
  ownConfigFiles: definition.ownConfigFiles ?? [],
  ownManifestKeys: definition.ownManifestKeys ?? [],
  check: pipe(
    Option.fromUndefinedOr(definition.check),
    Option.map((run) => runnerOf(definition)({ description: definition.key, run })),
  ),
  rules: pipe(Option.fromUndefinedOr(definition.rules), Option.map(withContext(definition))),
  commands: pipe(definition.commands ?? {}, Rec.map(runnerOf(definition))),
  cli: Option.fromUndefinedOr(definition.cli),
  install: pipe(Option.fromUndefinedOr(definition.install), Option.map(installerOf(definition))),
});

/** @stability experimental */
export const defineTool = <const Key extends string, Settings, Encoded>(
  definition: ToolDefinition<Key, Settings, Encoded>,
): Readonly<{
  key: Key;
  name: string;
  settings: Schema.Codec<Settings, Encoded>;
  task: Readonly<{ command: string }>;
}> => {
  registry().set(definition.key, registeredOf(definition));
  return {
    key: definition.key,
    name: unscoped(definition.manifest.name),
    settings: definition.settings,
    task: taskOf(definition.module),
  };
};

const byKey: Order.Order<RegisteredTool> = Order.mapInput(
  Order.String,
  ({ key }: RegisteredTool) => key,
);

/** @stability experimental */
export const registeredTools = (): readonly RegisteredTool[] =>
  Arr.sort(Arr.fromIterable(registry().values()), byKey);

/** @stability experimental */
export const registeredTool = (key: string): Option.Option<RegisteredTool> =>
  Option.fromUndefinedOr(registry().get(key));
