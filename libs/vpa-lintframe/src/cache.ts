import type { mergeOutcomes } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Formatter,
  Option,
  Path,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";

import { digestOf, digestOfFile } from "./digest.ts";
import { FixSchema } from "./fix-schema.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 vpa-lintframe.cache.files */
type Files = FileSystem.FileSystem | Path.Path;

/** @hime5 vpa-lintframe.cache.concurrency */
const CONCURRENCY = 8;

/** @hime5 vpa-lintframe.cache.settling-time */
const SETTLING_TIME = 2000;

/** @hime5 vpa-lintframe.cache.index-file */
const INDEX_FILE = "findings.json";

/** @hime5 vpa-lintframe.cache.lockfiles */
const LOCKFILES = ["node_modules/.pnpm/lock.yaml", "pnpm-lock.yaml"];

/** @hime5 vpa-lintframe.cache.position */
const PositionSchema = Schema.optional(Schema.Finite);

/** @hime5 vpa-lintframe.cache.finding */
const FindingSchema = Schema.Struct({
  rule: Schema.String,
  file: Schema.String,
  line: PositionSchema,
  column: PositionSchema,
  length: PositionSchema,
  excerpt: Schema.optional(Schema.String),
  message: Schema.String,
  fix: Schema.optional(FixSchema),
} satisfies Readonly<Record<keyof Finding, Schema.Top>>);

/** @hime5 vpa-lintframe.cache.entry-schema */
const EntrySchema = Schema.Struct({
  key: Schema.String,
  findings: FindingSchema.pipe(Schema.Array, Schema.OptionFromOptionalKey),
});

/** @hime5 vpa-lintframe.cache.index-schema */
const IndexSchema = Schema.fromJsonString(
  Schema.Struct({
    fingerprint: Schema.String,
    entries: Schema.Record(Schema.String, EntrySchema),
  }),
);

/** @hime5 vpa-lintframe.cache.entry */
interface Entry {
  readonly key: string;
  readonly findings: Option.Option<readonly Finding[]>;
}

/**
 * @hime5 vpa-lintframe.cache.entries
 * @internal
 */
export type Entries = Readonly<Record<string, Entry>>;

/**
 * @hime5 vpa-lintframe.cache.cache
 * @internal
 */
export interface Cache {
  readonly root: string;
  readonly index: string;
  readonly fingerprint: string;
  readonly entries: Entries;
}

/** @hime5 vpa-lintframe.cache.cache-request */
export interface CacheRequest {
  readonly root: string;
  readonly key: string;
  readonly identity: unknown;
  readonly sources: readonly string[];
}

/** @hime5 vpa-lintframe.cache.source */
type Source = readonly [string, string];

const isWrittenBefore = (time: number, { mtime }: FileSystem.File.Info): boolean =>
  Option.exists(mtime, (written) => written.getTime() < time);

const directoriesFrom = (path: Path.Path, start: string): readonly string[] =>
  Arr.unfold(
    Option.some(start),
    Option.map((directory) => [
      directory,
      pipe(
        path.dirname(directory),
        Option.liftPredicate((parent) => parent !== directory),
      ),
    ]),
  );

const lockfileAbove = (
  root: string,
): Effect.Effect<Option.Option<string>, PlatformError.PlatformError, Files> =>
  Effect.gen(function* lockfile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const candidates = pipe(
      directoriesFrom(path, root),
      Arr.flatMap((directory) =>
        pipe(
          LOCKFILES,
          Arr.map((file) => path.join(directory, file)),
        ),
      ),
    );
    return yield* Effect.findFirst(candidates, (file) => fs.exists(file));
  });

const settledSource =
  (root: string) =>
  (file: string): Effect.Effect<Option.Option<Source>, PlatformError.PlatformError, Files> =>
    Effect.gen(function* source() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const digest = yield* digestOfFile(file);
      const info = yield* fs.stat(file);
      return pipe(
        Option.some<Source>([path.relative(root, file), digest]),
        Option.filter(() => isWrittenBefore(performance.timeOrigin - SETTLING_TIME, info)),
      );
    });

const entriesIn = (
  index: string,
  fingerprint: string,
): Effect.Effect<Entries, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(index)),
    Effect.flatMap(Schema.decodeEffect(IndexSchema)),
    Effect.filterOrFail((stored) => stored.fingerprint === fingerprint),
    Effect.map(({ entries }) => entries),
    Effect.orElseSucceed(() => ({})),
  );

/** @internal */
export const openCache = ({
  root,
  key,
  identity,
  sources,
}: CacheRequest): Effect.Effect<Option.Option<Cache>, never, Files> =>
  Effect.gen(function* open() {
    const path = yield* Path.Path;
    const lockfile = yield* lockfileAbove(root);
    const read = yield* Effect.forEach(
      [...sources, ...Option.toArray(lockfile)],
      settledSource(root),
      { concurrency: CONCURRENCY },
    );
    const settled = yield* Effect.fromOption(Option.all(read));
    const sorted = pipe(
      settled,
      Arr.sortWith(([file]) => file, Str.Order),
    );
    const fingerprint = yield* digestOf(Formatter.format([identity, sorted]));
    const index = path.join(root, "node_modules", ".cache", key, INDEX_FILE);
    const entries = yield* entriesIn(index, fingerprint);
    return { root, index, fingerprint, entries };
  }).pipe(Effect.option);

/**
 * @hime5 vpa-lintframe.cache.draft
 * @internal
 */
export interface Draft {
  readonly file: string;
  readonly time: number;
}

/** @internal */
export const startDraft = ({
  index,
}: Cache): Effect.Effect<Option.Option<Draft>, never, Files | Scope.Scope> =>
  Effect.gen(function* start() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = path.dirname(index);
    yield* fs.makeDirectory(directory, { recursive: true });
    const file = yield* fs.makeTempFileScoped({ directory });
    const { mtime } = yield* fs.stat(file);
    const written = yield* Effect.fromOption(mtime);
    return { file, time: written.getTime() };
  }).pipe(Effect.option);

/** @internal */
export const isSettled = (
  { time }: Draft,
  file: string,
): Effect.Effect<boolean, PlatformError.PlatformError, Files> =>
  Effect.gen(function* settled() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const infos = yield* Effect.forEach([file, path.dirname(file)], (seen) => fs.stat(seen), {
      concurrency: 1,
    });
    return pipe(
      infos,
      Arr.every((info) => isWrittenBefore(time, info)),
    );
  });

/** @internal */
export const saveCache = (
  { index, fingerprint }: Cache,
  { file }: Draft,
  entries: Entries,
): Effect.Effect<void, never, FileSystem.FileSystem> =>
  Effect.gen(function* save() {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* Schema.encodeEffect(IndexSchema)({ fingerprint, entries });
    yield* fs.writeFileString(file, text);
    yield* fs.rename(file, index);
  }).pipe(Effect.ignore);
