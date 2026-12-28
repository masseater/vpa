import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { packageJsonAbove } from "@r_masseater/pnpm-files/node";
import {
  Array as Arr,
  Match,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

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

const namedBin =
  (name: string) =>
  (declared: Readonly<Record<string, string>> | string): Option.Option<string> =>
    Match.value(declared).pipe(
      Match.when(Predicate.isString, (path) => Option.some(path)),
      Match.orElse((paths) => Rec.get(paths, name)),
    );

/** @hime5 vpa.task.installed-manifest */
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

/** @internal */
export const taskOf = (module: string): Task =>
  pipe(
    binPathOf(module),
    Option.map((bin): Task => ({ command: `node ${bin}` })),
    Option.getOrElse((): Task => ({ command: "" })),
  );
