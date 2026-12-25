import type { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { sha256Of } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Ref,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Layer, Scope } from "effect";
import { Tar } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";

import type { Settings } from "#/settings.ts";

import { targetOf } from "./bin-entry.ts";
import { installTools } from "./index.ts";

/**
 * @hime5 vpa-dependencies.test.install-tools.fixture-services
 * @internal
 */
export type FixtureServices = Layer.Success<typeof fixtureLayer> | Scope.Scope;

/**
 * @hime5 vpa-dependencies.test.install-tools.world
 * @internal
 */
export interface World {
  readonly root: string;
  readonly cache: string;
  readonly requests: Ref.Ref<readonly string[]>;
}

/**
 * @hime5 vpa-dependencies.test.install-tools.answers
 * @internal
 */
export type Answers = Readonly<Record<string, () => Response>>;

/**
 * @hime5 vpa-dependencies.test.install-tools.attempt
 * @internal
 */
export interface Attempt {
  readonly settings: Settings;
  readonly answers: Answers;
  readonly environment?: Readonly<Record<string, string>>;
}

/**
 * @hime5 vpa-dependencies.test.install-tools.outcome
 * @internal
 */
export interface Outcome {
  readonly linked: number;
  readonly messages: readonly string[];
}

/** @hime5 vpa-dependencies.test.install-tools.not-found */
const NOT_FOUND = 404;

/**
 * @hime5 vpa-dependencies.test.install-tools.executable-mode
 * @internal
 */
export const EXECUTABLE = { mode: 0o755 };

/**
 * @hime5 vpa-dependencies.test.install-tools.text-mode
 * @internal
 */
export const TEXT = { mode: 0o644 };

/**
 * @hime5 vpa-dependencies.test.install-tools.platform
 * @internal
 */
export const PLATFORM = `${process.platform}-${process.arch}`;

/**
 * @hime5 vpa-dependencies.test.install-tools.other-platform
 * @internal
 */
export const OTHER = pipe(
  ["linux-x64", "darwin-arm64"],
  Arr.findFirst((platform) => platform !== PLATFORM),
  Option.getOrElse(() => "linux-x64"),
);

/**
 * @hime5 vpa-dependencies.test.install-tools.words
 * @internal
 */
export const WORDS = pipe(PLATFORM, Str.replace("win32", "windows"), Str.replace("x64", "amd64"));

/** @hime5 vpa-dependencies.test.install-tools.lock-file */
const LOCK_FILE = "vpa-lock.json";

/**
 * @hime5 vpa-dependencies.test.install-tools.conflict
 * @internal
 */
export const CONFLICT = "<<<<<<< ours\n{}\n=======\n{ }\n>>>>>>> theirs\n";

/**
 * @hime5 vpa-dependencies.test.install-tools.all-well
 * @internal
 */
export const ALL_WELL: Outcome = { linked: 1, messages: [] };

/**
 * @hime5 vpa-dependencies.test.install-tools.linked-demo
 * @internal
 */
export const LINKED_DEMO = { demo: "demo of version 1.2.3" };

/**
 * @hime5 vpa-dependencies.test.install-tools.nothing-done
 * @internal
 */
export const NOTHING_DONE: Outcome = { linked: 0, messages: [] };

/** @internal */
export const urlOf = (name: string, version: string): string =>
  `https://github.com/owner/${name}/releases/download/v${version}/${name}-${version}.tar.gz`;

/**
 * @hime5 vpa-dependencies.test.install-tools.url-of-demo
 * @internal
 */
export const URL_OF_DEMO = urlOf("demo", "1.2.3");

/** @internal */
export const toolAt = (name: string, version: string): Settings => ({
  [`owner/${name}`]: {
    version,
    assets: { [PLATFORM]: `${name}-{version}.tar.gz`, [OTHER]: "other.zip" },
  },
});

/**
 * @hime5 vpa-dependencies.test.install-tools.demo
 * @internal
 */
export const DEMO = toolAt("demo", "1.2.3");

/** @internal */
export const fileNameOf = (name: string): string => {
  if (process.platform === "win32") {
    return `${name}.exe`;
  }
  return name;
};

const zipped = (tar: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => {
  const stream = new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).bytes();
};

/** @internal */
export const answering = (entries: readonly Tar.Entry[]): Effect.Effect<() => Response> =>
  Stream.fromIterable(entries).pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    Stream.mkUint8Array,
    Effect.orDie,
    Effect.flatMap((tar) => Effect.promise(() => zipped(tar))),
    Effect.map((archive) => (): Response => new Response(new Uint8Array(archive))),
  );

/** @internal */
export const toolArchive = (name: string, version: string): Effect.Effect<() => Response> => {
  const directory = `${name}-${version}`;
  const program = `${directory}/bin/${fileNameOf(name)}`;
  return answering([
    Tar.file(`${directory}/README.md`, "x\n", TEXT),
    Tar.file(program, `${name} of version ${version}`, EXECUTABLE),
  ]);
};

/**
 * @hime5 vpa-dependencies.test.install-tools.releases
 * @internal
 */
export const releases: Effect.Effect<Answers> = Effect.gen(function* answers() {
  return {
    [URL_OF_DEMO]: yield* toolArchive("demo", "1.2.3"),
    [urlOf("demo", "1.3.0")]: yield* toolArchive("demo", "1.3.0"),
    [urlOf("other", "1.0.0")]: yield* toolArchive("other", "1.0.0"),
  };
});

/**
 * @hime5 vpa-dependencies.test.install-tools.published-anew
 * @internal
 */
export const publishedAnew: Effect.Effect<Answers> = answering([
  Tar.file(fileNameOf("demo"), "published anew", EXECUTABLE),
]).pipe(Effect.map((archive) => ({ [URL_OF_DEMO]: archive })));

/** @internal */
export const urlInRelease = (file: string): string =>
  `https://github.com/owner/demo/releases/download/v1.2.3/${file}`;

/**
 * @hime5 vpa-dependencies.test.install-tools.listing-of-demo
 * @internal
 */
export const LISTING_OF_DEMO = "https://api.github.com/repos/owner/demo/releases/tags/v1.2.3";

/**
 * @hime5 vpa-dependencies.test.install-tools.release-of-two
 * @internal
 */
export const releaseOfTwo: Effect.Effect<Answers> = Effect.gen(function* answers() {
  const demo = `demo-1.2.3-${WORDS}.tar.gz`;
  const helper = `helper-1.2.3-${WORDS}.tar.gz`;
  return {
    [LISTING_OF_DEMO]: (): Response =>
      Response.json({ assets: [{ name: demo }, { name: helper }] }),
    [urlInRelease(demo)]: yield* toolArchive("demo", "1.2.3"),
    [urlInRelease(helper)]: yield* toolArchive("helper", "1.2.3"),
  };
});

/** @hime5 vpa-dependencies.test.install-tools.temporary-directory */
const temporaryDirectory: Effect.Effect<string, never, FixtureServices> =
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" })),
    Effect.orDie,
  );

/**
 * @hime5 vpa-dependencies.test.install-tools.new-world
 * @internal
 */
export const newWorld: Effect.Effect<World, never, FixtureServices> = Effect.gen(function* world() {
  const root = yield* temporaryDirectory;
  const cache = yield* temporaryDirectory;
  const requests = yield* Ref.make<readonly string[]>([]);
  return { root, cache, requests };
});

/** @internal */
export const notFound = (): Response => new Response("", { status: NOT_FOUND });

/** @internal */
export const sha256At = (answers: Answers, url: string): Effect.Effect<string> => {
  const answer = Option.getOrElse(Rec.get(answers, url), () => notFound);
  return Effect.promise(() => answer().bytes()).pipe(Effect.flatMap(sha256Of));
};

const respondWith =
  ({ requests }: World, answers: Answers) =>
  (
    request: HttpClientRequest.HttpClientRequest,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
    const answer = Option.getOrElse(Rec.get(answers, request.url), () => notFound);
    return Ref.update(requests, Arr.append(request.url)).pipe(
      Effect.map(() => HttpClientResponse.fromWeb(request, answer())),
    );
  };

/** @internal */
export const install = (
  world: World,
  { settings, answers, environment = {} }: Attempt,
): Effect.Effect<Outcome, never, FixtureServices> => {
  const client = HttpClient.make(respondWith(world, answers));
  const variables = { XDG_CACHE_HOME: world.cache, LOCALAPPDATA: world.cache, ...environment };
  return installTools(world.root, settings).pipe(
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(variables)),
    Effect.map(Option.getOrElse(() => ({ count: NOTHING_DONE.linked, failures: [] }))),
    Effect.match({
      onFailure: ({ message }) => ({ linked: NOTHING_DONE.linked, messages: [message] }),
      onSuccess: ({ count, failures }) => ({
        linked: count,
        messages: pipe(
          failures,
          Arr.map(({ message }) => message),
        ),
      }),
    }),
  );
};

const linkedFile = (
  entry: string,
): Effect.Effect<readonly [string, string], never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = yield* targetOf(entry);
    const text = yield* Effect.fromOption(target).pipe(
      Effect.flatMap((file) => fs.readFileString(file)),
      Effect.orElseSucceed(() => "nothing"),
    );
    return [path.basename(entry, ".cmd"), text];
  });

/** @internal */
export const linkedIn = ({
  root,
}: World): Effect.Effect<Readonly<Record<string, string>>, never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const bin = path.join(root, "node_modules", ".bin");
    const entries = yield* fs.readDirectory(bin).pipe(Effect.orElseSucceed(() => []));
    const files = yield* Effect.forEach(entries, (entry) => linkedFile(path.join(bin, entry)), {
      concurrency: 1,
    });
    return Rec.fromEntries(files);
  });

/** @internal */
export const lockIn = ({ root }: World): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.readFileString(path.join(root, LOCK_FILE)).pipe(Effect.orDie);
  });

/** @internal */
export const writeLock = (
  { root }: World,
  text: string,
): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.writeFileString(path.join(root, LOCK_FILE), text).pipe(Effect.orDie);
  });

/** @internal */
export const changeTimes = ({
  root,
}: World): Effect.Effect<readonly unknown[], never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directories = [root, path.join(root, "node_modules", ".bin")];
    const found = yield* Effect.forEach(directories, (directory) => fs.stat(directory), {
      concurrency: 1,
    }).pipe(Effect.orDie);
    return pipe(
      found,
      Arr.map(({ mtime }) => mtime),
    );
  });

/** @internal */
export const mentions = ({ messages }: Outcome, phrase: string): boolean =>
  pipe(messages, Arr.some(Str.includes(phrase)));
