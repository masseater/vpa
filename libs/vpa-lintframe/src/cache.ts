import { toolFailed } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { digestOf } from "./digest.ts";
import { FixSchema } from "./fix-schema.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.cache.position */
const PositionSchema = Schema.optional(Schema.Finite);

/** @hime5 vpa-lintframe.cache.finding */
const FindingSchema = Schema.Struct({
  rule: Schema.String,
  file: Schema.String,
  line: PositionSchema,
  column: PositionSchema,
  length: PositionSchema,
  message: Schema.String,
  fix: Schema.optional(FixSchema),
});

/** @hime5 vpa-lintframe.cache.entry */
const EntrySchema = Schema.Struct({ key: Schema.String, findings: Schema.Array(FindingSchema) });

/** @hime5 vpa-lintframe.cache.entry-json */
const EntryJsonSchema = Schema.fromJsonString(EntrySchema);

/** @hime5 vpa-lintframe.cache.outside */
const OUTSIDE = "..";

/** @hime5 vpa-lintframe.cache.dependencies */
const DEPENDENCIES = "/node_modules/";

/**
 * @hime5 vpa-lintframe.cache.cache
 * @internal
 */
export interface Cache {
  readonly directory: string;
  readonly fingerprint: string;
}

/** @hime5 vpa-lintframe.cache.cache-request */
export interface CacheRequest {
  readonly root: string;
  readonly key: string;
  readonly parts: readonly string[];
  readonly configFiles: readonly string[];
}

/** @internal */
export const openCache = ({
  root,
  key,
  parts,
  configFiles,
}: CacheRequest): Effect.Effect<Cache, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* open() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const own = pipe(
      configFiles,
      Arr.filter(
        (file) =>
          !Str.startsWith(OUTSIDE)(path.relative(root, file)) && !Str.includes(DEPENDENCIES)(file),
      ),
    );
    const contents = yield* Effect.forEach(
      Arr.prepend(own, path.join(root, "pnpm-lock.yaml")),
      (file) => fs.readFileString(file).pipe(Effect.orElseSucceed(() => "")),
      { concurrency: "unbounded" },
    );
    const fingerprint = yield* digestOf([...parts, ...own, ...contents]);
    return { directory: path.join(root, "node_modules", ".cache", key), fingerprint };
  });

/**
 * @hime5 vpa-lintframe.cache.file-key
 * @internal
 */
export interface FileKey {
  readonly path: string;
  readonly text: string;
  readonly rules: string;
}

/** @hime5 vpa-lintframe.cache.located */
interface Located {
  readonly entry: string;
  readonly key: string;
}

const locate = (cache: Cache, file: FileKey): Effect.Effect<Located, never, Path.Path> =>
  Effect.gen(function* located() {
    const path = yield* Path.Path;
    const name = yield* digestOf([file.path]);
    const key = yield* digestOf([cache.fingerprint, file.path, file.rules, file.text]);
    return { entry: path.join(cache.directory, `${name}.json`), key };
  });

/** @internal */
export const recalled =
  (cache: Cache) =>
  (
    file: FileKey,
  ): Effect.Effect<Option.Option<readonly Finding[]>, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* recall() {
      const fs = yield* FileSystem.FileSystem;
      const { entry, key } = yield* locate(cache, file);
      const text = yield* fs.readFileString(entry).pipe(Effect.option);
      return pipe(
        text,
        Option.flatMap(Schema.decodeOption(EntryJsonSchema)),
        Option.filter((stored) => stored.key === key),
        Option.map((stored) => stored.findings),
      );
    });

/**
 * @hime5 vpa-lintframe.cache.remembered
 * @internal
 */
export interface Remembered {
  readonly file: FileKey;
  readonly findings: readonly Finding[];
}

/** @internal */
export const remember =
  (cache: Cache) =>
  ({
    file,
    findings,
  }: Remembered): Effect.Effect<void, ToolError, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* store() {
      const fs = yield* FileSystem.FileSystem;
      const { entry, key } = yield* locate(cache, file);
      const text = yield* Schema.encodeEffect(EntryJsonSchema)({ key, findings });
      yield* fs.makeDirectory(cache.directory, { recursive: true });
      yield* fs.writeFileString(entry, text);
    }).pipe(Effect.mapError(toolFailed("cache")));
