import { toolFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Schema,
  String as Str,
  pipe,
} from "effect";

import type { ToolError, ToolServices } from "./tool-types.ts";

/** @hime5 vpa-fallow.fallow-capabilities.file */
const FILE = "node_modules/fallow/capabilities.json";

/** @hime5 vpa-fallow.fallow-capabilities.flag-prefix */
const FLAG_PREFIX = "-";

/** @hime5 vpa-fallow.fallow-capabilities.end-of-flags */
const END_OF_FLAGS = "--";

/** @hime5 vpa-fallow.fallow-capabilities.word-separator */
const SEPARATOR = " ";

/** @hime5 vpa-fallow.fallow-capabilities.config-flag */
const CONFIG = "--config";

/** @hime5 vpa-fallow.fallow-capabilities.support */
const Support = Schema.Struct({ command: Schema.String, status: Schema.String });

/** @hime5 vpa-fallow.fallow-capabilities.command-support */
const CommandSupport = Schema.Struct({ commands: Schema.Array(Support) });

/** @hime5 vpa-fallow.fallow-capabilities.global-flag */
const GlobalFlag = Schema.Struct({
  name: Schema.String,
  command_support: CommandSupport.pipe(Schema.NullOr, Schema.optional),
});

/** @hime5 vpa-fallow.fallow-capabilities.capabilities */
const CapabilitiesSchema = Schema.Struct({
  commands: Schema.Array(Schema.Struct({ name: Schema.String })),
  global_flags: Schema.Array(GlobalFlag),
});

/** @internal */
export type Capabilities = typeof CapabilitiesSchema.Type;

/** @internal */
export const capabilitiesIn: (
  root: string,
) => Effect.Effect<Option.Option<Capabilities>, ToolError, ToolServices> = Effect.fn(
  function* capabilitiesIn(root: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs.readFileString(path.join(root, FILE));
    return yield* Schema.decodeEffect(Schema.fromJsonString(CapabilitiesSchema))(text);
  },
  Effect.asSome,
  Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
  Effect.mapError(toolFailed(FILE)),
);

const isCommand =
  ({ commands }: Capabilities) =>
  (word: string): boolean =>
    pipe(
      commands,
      Arr.some(({ name }) => name === word),
    );

/** @internal */
export const isForFallow =
  (capabilities: Capabilities) =>
  (given: readonly string[]): boolean =>
    pipe(
      Arr.head(given),
      Option.exists(
        (first) => Str.startsWith(FLAG_PREFIX)(first) || isCommand(capabilities)(first),
      ),
    );

const supportOfConfig = ({ global_flags: flags }: Capabilities): readonly (typeof Support.Type)[] =>
  pipe(
    flags,
    Arr.findFirst(({ name }) => name === CONFIG),
    Option.flatMap(({ command_support: support }) => Option.fromNullishOr(support)),
    Option.match({ onNone: () => [], onSome: ({ commands }) => commands }),
  );

const byLength = Order.mapInput(Order.Number, ({ command }: typeof Support.Type) => command.length);

const readsConfig = (capabilities: Capabilities, flags: readonly string[]): boolean => {
  const named = pipe(
    flags,
    Arr.filter((word) => !Str.startsWith(FLAG_PREFIX)(word)),
    Arr.dropWhile((word) => !isCommand(capabilities)(word)),
    Arr.append(""),
    Arr.join(SEPARATOR),
  );
  return !pipe(
    supportOfConfig(capabilities),
    Arr.filter(({ command }) => Str.startsWith(`${command}${SEPARATOR}`)(named)),
    Arr.sortBy(Order.flip(byLength)),
    Arr.head,
    Option.exists(({ status }) => status === "rejected"),
  );
};

/** @internal */
export const withConfig =
  (capabilities: Capabilities, configFile: string) =>
  (given: readonly string[]): readonly string[] => {
    const [flags, rest] = Arr.span(given, (word) => word !== END_OF_FLAGS);
    if (!readsConfig(capabilities, flags)) {
      return given;
    }
    return [...flags, CONFIG, configFile, ...rest];
  };
