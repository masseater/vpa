import type { decodeVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Effect, Option, Order, Record as Rec, Schema, pipe } from "effect";
import type { FileSystem, Path } from "effect";
import type { Command } from "effect/cli";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import type { Outcome } from "#/diagnostic.ts";
import { checksFailed } from "#/errors.ts";
import type { CommandError, ToolError, VpaError } from "#/errors.ts";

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

/** @hime5 vpa.tool.named-argument */
export interface NamedArgument {
  readonly name: string;
  readonly description: string;
  readonly default?: string;
}

/** @hime5 vpa.tool.usage */
export interface Usage {
  readonly takes: NamedArgument | "nothing" | "pathspecs";
  readonly fixes: boolean;
}

/** @stability experimental */
export interface ToolCommand<Settings> extends Usage {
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
export interface Definition<Key extends string, Settings, Encoded> {
  readonly key: Key;
  readonly manifest: PackageManifest;
  readonly settings: Schema.Codec<Settings, Encoded>;
  readonly ownConfigFiles?: readonly string[];
  readonly ownManifestKeys?: readonly string[];
}

/** @stability experimental */
export interface InstallerDefinition<Key extends string, Settings, Encoded> extends Definition<
  Key,
  Settings,
  Encoded
> {
  readonly install: InstallRun<Settings>;
}

/** @stability experimental */
export interface ToolDefinition<Key extends string, Settings, Encoded>
  extends Definition<Key, Settings, Encoded>, Usage {
  readonly module: string;
  readonly check: ToolRun<Settings>;
  readonly rules?: ToolRules<Settings>;
  readonly commands?: Readonly<Record<string, ToolCommand<Settings>>>;
  readonly cli?: ToolCli;
  readonly install?: InstallRun<Settings>;
}

export interface Installer<Key extends string = string, Settings = unknown, Encoded = unknown> {
  readonly key: Key;
  readonly name: string;
  readonly settings: Schema.Codec<Settings, Encoded>;
}

export interface Tool<
  Key extends string = string,
  Settings = unknown,
  Encoded = unknown,
> extends Installer<Key, Settings, Encoded> {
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
export interface Runner extends Usage {
  readonly description: string;
  readonly run: (
    root: string,
    config: LoadedConfig,
    given: readonly string[],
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

class ToolRegistry {
  readonly #tools: Map<string, RegisteredTool>;

  public constructor() {
    globalThis.vpaRegisteredTools ??= new Map<string, RegisteredTool>();
    this.#tools = globalThis.vpaRegisteredTools;
  }

  public readonly add = (tool: RegisteredTool): RegisteredTool => {
    this.#tools.set(tool.key, tool);
    return tool;
  };

  public readonly all = (): readonly RegisteredTool[] => [...this.#tools.values()];

  public readonly named = (key: string): Option.Option<RegisteredTool> =>
    Option.fromUndefinedOr(this.#tools.get(key));
}

/** @hime5 vpa.define-tool.registry */
const registry = new ToolRegistry();

const decodeIn =
  <Key extends string, Settings, Encoded>({ key, settings }: Definition<Key, Settings, Encoded>) =>
  (config: LoadedConfig): Effect.Effect<Settings, VpaError> =>
    pipe(
      Rec.get(config.values, key),
      Option.getOrElse((): unknown => ({})),
      (raw) => Schema.decodeUnknownEffect(settings)(raw, { onExcessProperty: "error" }),
      Effect.mapError((issue) =>
        checksFailed(`vite.config.ts の ${key} の形が合わない\n  ${issue.message}`),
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
  ({ description, takes, fixes, run }: ToolCommand<Settings>): Runner => ({
    description,
    takes,
    fixes,
    run: withContext(definition)(run),
  });

const installerOf =
  <Key extends string, Settings, Encoded>(definition: Definition<Key, Settings, Encoded>) =>
  (install: InstallRun<Settings>) =>
  (root: string, config: LoadedConfig): Effect.Effect<void, ToolError, InstallServices> =>
    pipe(
      Rec.get(config.values, definition.key),
      Option.match({
        onNone: () => Effect.fail(checksFailed(`vite.config.ts に ${definition.key} の設定が無い`)),
        onSome: () =>
          decodeIn(definition)(config).pipe(
            Effect.flatMap((settings) =>
              install({ key: definition.key, root, configFiles: config.files, settings }),
            ),
          ),
      }),
    );

const register = <Key extends string, Settings, Encoded>(
  definition: Definition<Key, Settings, Encoded>,
  runs: Pick<RegisteredTool, "check" | "cli" | "commands" | "install" | "rules">,
): Installer<Key, Settings, Encoded> => {
  const { key, manifest, settings } = definition;
  const name = unscoped(manifest.name);
  registry.add({
    key,
    name,
    version: manifest.version,
    description: manifest.description ?? key,
    ownConfigFiles: definition.ownConfigFiles ?? [],
    ownManifestKeys: definition.ownManifestKeys ?? [],
    ...runs,
  });
  return { key, name, settings };
};

/** @stability experimental */
export const defineInstaller = <const Key extends string, Settings, Encoded>(
  definition: InstallerDefinition<Key, Settings, Encoded>,
): Readonly<{ key: Key; name: string; settings: Schema.Codec<Settings, Encoded> }> =>
  register(definition, {
    check: Option.none(),
    rules: Option.none(),
    commands: {},
    cli: Option.none(),
    install: Option.some(installerOf(definition)(definition.install)),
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
  const { key, module, takes, fixes, check, rules, commands = {}, cli, install } = definition;
  const toRunner = runnerOf(definition);
  const toInstall = installerOf(definition);
  const toLister = withContext(definition);
  const runner = toRunner({ description: key, takes, fixes, run: check });
  const tool = register(definition, {
    check: Option.some(runner),
    rules: pipe(Option.fromUndefinedOr(rules), Option.map(toLister)),
    commands: pipe(commands, Rec.map(toRunner)),
    cli: Option.fromUndefinedOr(cli),
    install: pipe(Option.fromUndefinedOr(install), Option.map(toInstall)),
  });
  return {
    ...tool,
    get task(): Task {
      return taskOf(module);
    },
  };
};

const byKey: Order.Order<RegisteredTool> = Order.mapInput(
  Order.String,
  ({ key }: RegisteredTool) => key,
);

/** @stability experimental */
export const registeredTools = (): readonly RegisteredTool[] => Arr.sort(registry.all(), byKey);

/** @stability experimental */
export const registeredTool = registry.named;
