import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { packageJsonAbove } from "@r_masseater/node-repo/kestrion/node";
import type { decodeVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  Array as Arr,
  Effect,
  Match,
  Option,
  Order,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { FileSystem, Path, PlatformError } from "effect";
import type { Command } from "effect/cli";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import type { Outcome } from "./diagnostic.ts";
import { checksFailed } from "./errors.ts";
import type { VpaError } from "./errors.ts";

/**
 * @hime5 vpa.tool.tool-error
 * @stability experimental
 */
export type ToolError = VpaError | PlatformError.PlatformError | Schema.SchemaError;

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
export type ToolCommandLine = Command.Command<string, never, unknown, ToolError, ToolServices>;

/**
 * @hime5 vpa.tool.cli
 * @stability experimental
 */
export type ToolCli = (
  command: ToolCommandLine,
  commands: readonly ToolCommandLine[],
) => ToolCommandLine;

/** @stability experimental */
export type InstallRun<Settings> = (
  context: Omit<ToolContext<Settings>, "arguments">,
) => Effect.Effect<void, ToolError, InstallServices>;

/** @stability experimental */
export type PackageManifest = Pick<
  Option.Option.Value<ReturnType<typeof decodeVersionedPackageJson>>,
  "name" | "version" | "description" | "bin"
>;

/** @hime5 vpa.tool.task */
export interface Task {
  readonly command: string;
}

/** @stability experimental */
export interface ToolDefinition<Key extends string, Settings, Encoded> {
  readonly key: Key;
  readonly manifest: PackageManifest;
  readonly module: string;
  readonly settings: Schema.Codec<Settings, Encoded>;
  readonly ownConfigFiles?: readonly string[];
  readonly ownManifestKeys?: readonly string[];
  readonly check?: ToolRun<Settings>;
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

/** @hime5 vpa.tool.scope-separator */
const SCOPE_SEPARATOR = "/";

const unscoped = (name: string): string =>
  pipe(
    Str.split(name, SCOPE_SEPARATOR),
    Arr.last,
    Option.getOrElse(() => name),
  );

const namedBin =
  (name: string) =>
  (declared: Readonly<Record<string, string>> | string): Option.Option<string> =>
    Match.value(declared).pipe(
      Match.when(Predicate.isString, (path) => Option.some(path)),
      Match.orElse((paths) => Rec.get(paths, name)),
    );

/** @hime5 vpa.tool.installed-manifest */
const InstalledManifest = Schema.Struct({
  name: Schema.String,
  bin: Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
});

const binEntry = (file: string): Option.Option<string> =>
  pipe(
    file,
    Option.liftThrowable((path): unknown => createRequire(path)(path)),
    Option.flatMap(Schema.decodeUnknownOption(InstalledManifest)),
    Option.flatMap(({ bin, name }) => namedBin(unscoped(name))(bin)),
  );

const directoryOf = (module: string): string => fileURLToPath(new URL(".", module));

const binPathOf = (module: string): Option.Option<string> =>
  pipe(
    packageJsonAbove(directoryOf(module)),
    Option.flatMap((file) =>
      Option.map(binEntry(file), (entry) => fileURLToPath(new URL(entry, pathToFileURL(file)))),
    ),
  );

const taskOf = (module: string): Task =>
  pipe(
    binPathOf(module),
    Option.map((bin): Task => ({ command: `node ${bin}` })),
    Option.getOrElse((): Task => ({ command: "" })),
  );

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

const runnerOf =
  <Key extends string, Settings, Encoded>(definition: ToolDefinition<Key, Settings, Encoded>) =>
  (command: ToolCommand<Settings>): Runner => ({
    description: command.description,
    run: (root, config, pathspecs) =>
      decodeIn(definition)(config).pipe(
        Effect.flatMap((settings) =>
          command.run({
            key: definition.key,
            root,
            configFiles: config.files,
            settings,
            arguments: pathspecs,
          }),
        ),
      ),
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
