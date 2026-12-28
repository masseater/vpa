import { checksFailed, loadConfig, toolFailed } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { LAUNCHER } from "./fallow-check.ts";
import { exitCodeOf } from "./fallow-launch.ts";
import { SettingsSchema } from "./settings.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-fallow.fallow-command.key */
const KEY = "fallow";

/** @hime5 vpa-fallow.fallow-command.flag */
const FLAG = "-";

/**
 * @hime5 vpa-fallow.fallow-command.commands
 * @internal
 */
export const FALLOW_COMMANDS: readonly string[] = [
  "agent",
  "architecture",
  "audit",
  "audit-cache",
  "baselines",
  "ci",
  "ci-template",
  "cloud",
  "config",
  "config-schema",
  "coverage",
  "dead-code",
  "decision-surface",
  "doctor",
  "dupes",
  "explain",
  "feedback",
  "fix",
  "flags",
  "guard",
  "health",
  "hooks",
  "impact",
  "init",
  "inspect",
  "license",
  "list",
  "migrate",
  "mutation",
  "plugin-check",
  "plugin-schema",
  "recommend",
  "report",
  "rule-pack",
  "rule-pack-schema",
  "schema",
  "security",
  "setup-hooks",
  "similar-code",
  "suppressions",
  "telemetry",
  "trace",
  "trace-error",
  "type-aware",
  "viz",
  "watch",
  "workspaces",
];

/** @internal */
export const isForFallow = (given: readonly string[]): boolean =>
  pipe(
    Arr.head(given),
    Option.exists((first) => Str.startsWith(FLAG)(first) || Arr.contains(FALLOW_COMMANDS, first)),
  );

const settingsIn = Effect.fn(function* settingsIn(root: string) {
  const { values } = yield* loadConfig(root, KEY);
  const given = pipe(
    Rec.get(values, KEY),
    Option.getOrElse((): unknown => ({})),
  );
  return yield* Schema.decodeUnknownEffect(SettingsSchema)(given).pipe(
    Effect.mapError(toolFailed("vpa-fallow")),
  );
});

/** @internal */
export const runFallow = (given: readonly string[]): Effect.Effect<void, ToolError, ToolServices> =>
  Effect.gen(function* passThrough() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = path.resolve(".");
    const launcher = path.join(root, LAUNCHER);
    const isInstalled = yield* fs.exists(launcher).pipe(Effect.mapError(toolFailed(launcher)));
    if (!isInstalled) {
      return yield* checksFailed("vpa-fallow: vite.config.ts の隣に fallow が入っていない");
    }
    const settings = yield* settingsIn(root);
    const code = yield* exitCodeOf({ root, launcher, settings }, given);
    return yield* Effect.sync(() => {
      process.exitCode = code;
    });
  });
