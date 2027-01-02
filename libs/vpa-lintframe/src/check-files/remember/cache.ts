import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Formatter,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";

import {
  digestOf,
  digestOfFile,
  isWrittenBefore,
} from "#/check-files/remember/watch-files/index.ts";
import type { FileServices } from "#/check-files/remember/watch-files/index.ts";
import { FixSchema } from "#/fix-schema.ts";
import type { Finding } from "#/tool-types.ts";

import { loadedModules } from "./loaded-modules.ts";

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

/** @hime5 vpa-lintframe.cache.finding-fields */
const FINDING_FIELDS = {
  rule: Schema.String,
  file: Schema.String,
  line: PositionSchema,
  column: PositionSchema,
  length: PositionSchema,
  excerpt: Schema.optional(Schema.String),
  message: Schema.String,
  fix: Schema.optional(FixSchema),
} satisfies Readonly<Record<keyof Finding, Schema.Top>>;

/** @hime5 vpa-lintframe.cache.entry-schema */
const EntrySchema = Schema.Struct({
  key: Schema.String,
  findings: Schema.Struct(FINDING_FIELDS).pipe(Schema.Array, Schema.OptionFromOptionalKey),
  reads: Schema.String.pipe(Schema.Array, Schema.OptionFromOptionalKey),
});

/** @hime5 vpa-lintframe.cache.index-schema */
const IndexSchema = Schema.fromJsonString(
  Schema.Struct({
    fingerprint: Schema.String,
    modules: Schema.Record(Schema.String, Schema.String),
    entries: Schema.Record(Schema.String, EntrySchema),
  }),
);

/** @hime5 vpa-lintframe.cache.entry */
interface Entry {
  readonly key: string;
  readonly findings: Option.Option<readonly Finding[]>;
  readonly reads: Option.Option<readonly string[]>;
}

/**
 * @hime5 vpa-lintframe.cache.entries
 * @internal
 */
export type Entries = Readonly<Record<string, Entry>>;

/** @hime5 vpa-lintframe.cache.modules */
type Modules = Readonly<Record<string, string>>;

type Stored = Pick<Cache, "entries" | "modules">;

/** @hime5 vpa-lintframe.cache.nothing-stored */
const NOTHING_STORED: Stored = { modules: {}, entries: {} };

/**
 * @hime5 vpa-lintframe.cache.cache
 * @internal
 */
export interface Cache {
  readonly root: string;
  readonly index: string;
  readonly fingerprint: string;
  readonly modules: Modules;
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

const lockfileAbove = Effect.fn(function* lockfileAbove(
  root: string,
): Effect.fn.Return<Option.Option<string>, PlatformError.PlatformError, FileServices> {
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

const settledSource = (
  root: string,
): ((
  file: string,
) => Effect.Effect<Option.Option<Source>, PlatformError.PlatformError, FileServices>) =>
  Effect.fn(function* source(
    file: string,
  ): Effect.fn.Return<Option.Option<Source>, PlatformError.PlatformError, FileServices> {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const digest = yield* digestOfFile(file);
    const info = yield* fs.stat(file);
    return pipe(
      Option.some<Source>([path.relative(root, file), digest]),
      Option.filter(() => isWrittenBefore(performance.timeOrigin - SETTLING_TIME, info)),
    );
  });

const settledSources = Effect.fn(function* settledSources(
  root: string,
  files: readonly string[],
): Effect.fn.Return<Option.Option<readonly Source[]>, PlatformError.PlatformError, FileServices> {
  const read = yield* Effect.forEach(files, settledSource(root), { concurrency: CONCURRENCY });
  return Option.all(read);
});

const areUnchanged =
  (root: string) =>
  ({ modules }: Stored): Effect.Effect<boolean, PlatformError.PlatformError, FileServices> => {
    const isUnchanged = ([file, digest]: Source): boolean =>
      pipe(Rec.get(modules, file), Option.contains(digest));
    const areAllUnchanged = (read: readonly Source[]): boolean =>
      pipe(read, Arr.every(isUnchanged));
    return Path.Path.pipe(
      Effect.flatMap((path) => {
        const files = pipe(
          Rec.keys(modules),
          Arr.map((file) => path.resolve(root, file)),
        );
        return settledSources(root, files);
      }),
      Effect.map(Option.exists(areAllUnchanged)),
    );
  };

const storedIn = (
  { root, index }: Pick<Cache, "index" | "root">,
  fingerprint: string,
): Effect.Effect<Stored, never, FileServices> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(index)),
    Effect.flatMap(Schema.decodeEffect(IndexSchema)),
    Effect.filterOrFail((stored) => stored.fingerprint === fingerprint),
    Effect.tap((stored) =>
      areUnchanged(root)(stored).pipe(Effect.filterOrFail((isUnchanged) => isUnchanged)),
    ),
    Effect.tapError(Effect.logDebug),
    Effect.orElseSucceed(() => NOTHING_STORED),
  );

/** @internal */
export const openCache = Effect.fn(
  function* openCache({ root, key, identity, sources }: CacheRequest) {
    const path = yield* Path.Path;
    const lockfile = yield* lockfileAbove(root).pipe(Effect.flatMap(Effect.fromOption));
    const read = yield* settledSources(root, [...sources, lockfile]);
    const settled = yield* Effect.fromOption(read);
    const sorted = pipe(
      settled,
      Arr.sortWith(([file]) => file, Str.Order),
    );
    const fingerprint = yield* digestOf(Formatter.format([identity, sorted]));
    const index = path.join(root, NODE_MODULES_DIRECTORY, ".cache", key, INDEX_FILE);
    const { modules, entries } = yield* storedIn({ root, index }, fingerprint);
    return { root, index, fingerprint, modules, entries };
  },
  Effect.tapError(Effect.logDebug),
  Effect.option,
);

/**
 * @hime5 vpa-lintframe.cache.draft
 * @internal
 */
export interface Draft {
  readonly file: string;
  readonly time: number;
}

/** @internal */
export const startDraft: (
  request: Cache,
) => Effect.Effect<Option.Option<Draft>, never, FileServices | Scope.Scope> = Effect.fn(
  function* startDraft({ index }: Cache) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = path.dirname(index);
    yield* fs.makeDirectory(directory, { recursive: true });
    const file = yield* fs.makeTempFileScoped({ directory });
    const { mtime } = yield* fs.stat(file);
    const written = yield* Effect.fromOption(mtime);
    return { file, time: written.getTime() };
  },
  Effect.tapError(Effect.logDebug),
  Effect.option,
);

/** @internal */
export const saveCache = Effect.fn(
  function* saveCache(
    { root, index, fingerprint, modules }: Cache,
    { file }: Draft,
    entries: Entries,
  ) {
    const fs = yield* FileSystem.FileSystem;
    const read = yield* settledSources(root, loadedModules());
    const loaded = yield* Effect.fromOption(read);
    const text = yield* Schema.encodeEffect(IndexSchema)({
      fingerprint,
      modules: { ...modules, ...Rec.fromEntries(loaded) },
      entries,
    });
    yield* fs.writeFileString(file, text);
    yield* fs.rename(file, index);
  },
  Effect.ignore({ log: "Debug" }),
);
