import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { packageJsonAbove } from "@r_masseater/pnpm-files/node";
import {
  Array as Arr,
  Match,
  Option,
  Predicate,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { configMissing } from "#/errors.ts";
import type { VpaError } from "#/errors.ts";

/** @hime5 vpa.task.task */
export interface Task {
  readonly command: string;
}

/** @hime5 vpa.task.scope-separator */
const SCOPE_SEPARATOR = "/";

/** @internal */
export const unscoped = (name: string): string =>
  pipe(
    Str.split(name, SCOPE_SEPARATOR),
    Arr.last,
    Option.getOrElse(() => name),
  );

/** @hime5 vpa.task.declared-bin */
const DeclaredBin = Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]);

const namedBin =
  (name: string) =>
  (declared: typeof DeclaredBin.Type): Option.Option<string> =>
    Match.value(declared).pipe(
      Match.when(Predicate.isString, (path) => Option.some(path)),
      Match.orElse((paths) => Rec.get(paths, name)),
    );

/** @hime5 vpa.task.installed-manifest */
const InstalledManifest = Schema.Struct({
  name: Schema.String,
  bin: Schema.optional(DeclaredBin),
});

const manifestIn = (file: string): Result.Result<typeof InstalledManifest.Type, VpaError> =>
  pipe(
    Result.try((): unknown => createRequire(file)(file)),
    Result.flatMap(Schema.decodeUnknownResult(InstalledManifest)),
    Result.mapError((cause) => configMissing(`${file} を読めない: ${String(cause)}`)),
  );

const commandIn = (file: string): Result.Result<string, VpaError> =>
  pipe(
    manifestIn(file),
    Result.flatMap(({ name, bin = {} }) => {
      const command = unscoped(name);
      return Result.fromOption(namedBin(command)(bin), () =>
        configMissing(
          `${file} の bin に ${command} が無い。"bin": { "${command}": "<コマンドのファイル>" } を書く`,
        ),
      );
    }),
    Result.map((entry) => fileURLToPath(new URL(entry, pathToFileURL(file)))),
  );

/** @internal */
export const taskOf = (module: string): Task => {
  const directory = fileURLToPath(new URL(".", module));
  const command = pipe(
    packageJsonAbove(directory),
    Result.fromOption(() => configMissing(`${directory} の上に package.json が無い`)),
    Result.flatMap(commandIn),
    Result.getOrThrowWith((failure) => failure),
  );
  return { command: `node "${command}"` };
};
