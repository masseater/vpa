import { captured } from "@r_masseater/node-repo/process";
import { isInside } from "@r_masseater/quinvaro/path";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Redacted,
  String as Str,
  pipe,
} from "effect";
import type { Cause, PlatformError } from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient, HttpClientError } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import type { RemoteSkillSource } from "#/config/index.ts";
import { checksFailed, toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";
import { fetchBytes } from "#/http.ts";
import { readTarGz } from "#/tar-gz.ts";
import type { TarEntry } from "#/tar-gz.ts";

import { skillNameOf } from "./skill-frontmatter.ts";

/**
 * @hime5 vite-plus-adopt.archive.git-services
 * @internal
 */
export type GitServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 vite-plus-adopt.archive.git-error */
type GitError = VpToolsError | PlatformError.PlatformError;

/**
 * @hime5 vite-plus-adopt.archive.download-services
 * @internal
 */
export type DownloadServices = GitServices | HttpClient.HttpClient;

/**
 * @hime5 vite-plus-adopt.archive.declared
 * @internal
 */
export interface Declared {
  readonly repository: string;
  readonly source: RemoteSkillSource;
}

/**
 * @hime5 vite-plus-adopt.archive.found-skill
 * @internal
 */
export interface FoundSkill {
  readonly name: string;
  readonly directory: string;
}

/**
 * @hime5 vite-plus-adopt.archive.path-separator
 * @internal
 */
export const SEPARATOR = "/";

/** @hime5 vite-plus-adopt.archive.skill-file */
const SKILL_FILE = "SKILL.md";

/** @hime5 vite-plus-adopt.archive.next-offset */
const NEXT = 1;

/** @hime5 vite-plus-adopt.archive.start */
const START = 0;

/** @hime5 vite-plus-adopt.archive.single */
const SINGLE = 1;

/** @hime5 vite-plus-adopt.archive.short-commit */
const SHORT_COMMIT = 7;

const afterFirstSegment = (path: string): string =>
  pipe(
    path,
    Str.indexOf(SEPARATOR),
    Option.match({ onNone: () => path, onSome: (at) => Str.slice(at + NEXT)(path) }),
  );

const withoutTopDirectory = ({ header, bytes }: TarEntry): TarEntry => ({
  header: { ...header, path: afterFirstSegment(header.path) },
  bytes,
});

const parentOf = (path: string): string =>
  pipe(
    path,
    Str.lastIndexOf(SEPARATOR),
    Option.match({ onNone: () => "", onSome: (at) => Str.slice(START, at)(path) }),
  );

const isSkillFile =
  (roots: readonly string[]) =>
  (entry: TarEntry): boolean =>
    entry.header.type === "File" &&
    (entry.header.path === SKILL_FILE ||
      Str.endsWith(`${SEPARATOR}${SKILL_FILE}`)(entry.header.path)) &&
    pipe(
      roots,
      Arr.some((root) => isInside(root)(entry.header.path)),
    );

/** @hime5 vite-plus-adopt.archive.whole-repository */
const WHOLE_REPOSITORY: readonly string[] = [""];

const rootsOf = (root: Declared["source"]["root"]): readonly string[] =>
  pipe(
    Option.fromNullishOr(root),
    Option.match({ onNone: () => WHOLE_REPOSITORY, onSome: Arr.ensure }),
  );

/** @hime5 vite-plus-adopt.archive.candidate */
interface Candidate {
  readonly directory: string;
  readonly name: Option.Option<string>;
}

const isOutermost =
  (candidates: readonly Candidate[]) =>
  ({ directory }: Candidate): boolean =>
    !pipe(
      candidates,
      Arr.some((other) => other.directory !== directory && isInside(other.directory)(directory)),
    );

const toFound = ({ directory, name }: Candidate): readonly FoundSkill[] =>
  pipe(
    name,
    Option.map((found): FoundSkill => ({ name: found, directory })),
    Option.toArray,
  );

const duplicatesOf = (found: readonly FoundSkill[]): readonly string[] =>
  pipe(
    found,
    Arr.groupBy(({ name }) => name),
    Rec.filter((group) => group.length > SINGLE),
    Rec.keys,
  );

/** @internal */
export const skillsIn =
  ({ repository, source }: Declared) =>
  (entries: readonly TarEntry[]): Effect.Effect<readonly FoundSkill[], VpToolsError> => {
    const decoder = new TextDecoder();
    const roots = rootsOf(source.root);
    const candidates = pipe(
      entries,
      Arr.filter(isSkillFile(roots)),
      Arr.map(({ header, bytes }): Candidate => ({
        directory: parentOf(header.path),
        name: skillNameOf(decoder.decode(bytes)),
      })),
    );
    const found = pipe(candidates, Arr.filter(isOutermost(candidates)), Arr.flatMap(toFound));
    const duplicated = duplicatesOf(found);
    if (Arr.isReadonlyArrayNonEmpty(duplicated)) {
      return Effect.fail(
        checksFailed(
          `${repository} declares ${Arr.join(duplicated, ", ")} in more than one folder`,
        ),
      );
    }
    return Effect.succeed(found);
  };

/** @internal */
export const labelOf = ({ repository, source }: Declared): string =>
  `${repository}@${Str.slice(START, SHORT_COMMIT)(source.commit)}`;

const codeload = ({ repository, source }: Declared): HttpClientRequest.HttpClientRequest =>
  HttpClientRequest.get(`https://codeload.github.com/${repository}/tar.gz/${source.commit}`);

const api =
  ({ repository, source }: Declared) =>
  (token: Redacted.Redacted): HttpClientRequest.HttpClientRequest =>
    HttpClientRequest.get(
      `https://api.github.com/repos/${repository}/tarball/${source.commit}`,
    ).pipe(HttpClientRequest.bearerToken(Redacted.value(token)));

/** @hime5 vite-plus-adopt.archive.github-token */
const githubToken: Effect.Effect<Option.Option<Redacted.Redacted>> = Config.option(
  Config.Redacted("GITHUB_TOKEN"),
).pipe(Effect.orElseSucceed(Option.none));

/** @hime5 vite-plus-adopt.archive.git-archive */
const GIT_ARCHIVE = "skills.tar.gz";

/** @hime5 vite-plus-adopt.archive.git-prefix */
const GIT_PREFIX = "archive/";

const git =
  (cwd: string) =>
  (args: readonly string[]): Effect.Effect<void, GitError, GitServices> =>
    captured({ cwd, command: "git", args }).pipe(
      Effect.filterOrFail(
        ({ valid }) => valid,
        ({ output }) => toolFailed(`git ${Arr.join(args, " ")}`)(output),
      ),
      Effect.asVoid,
    );

const fromGit = ({
  repository,
  source,
}: Declared): Effect.Effect<Uint8Array, GitError, GitServices> =>
  Effect.gen(function* cloneArchive() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fileSystem.makeTempDirectoryScoped();
    const archive = path.join(directory, GIT_ARCHIVE);
    const inRepository = git(directory);
    yield* inRepository(["init", "--quiet"]);
    yield* inRepository([
      "fetch",
      "--quiet",
      "--depth=1",
      `https://github.com/${repository}.git`,
      source.commit,
    ]);
    yield* inRepository([
      "archive",
      "--format=tar.gz",
      `--prefix=${GIT_PREFIX}`,
      `--output=${archive}`,
      "FETCH_HEAD",
    ]);
    return yield* fileSystem.readFile(archive);
  }).pipe(Effect.scoped);

const fromApi = (
  declared: Declared,
): Effect.Effect<
  Uint8Array,
  Cause.NoSuchElementError | HttpClientError.HttpClientError,
  HttpClient.HttpClient
> =>
  githubToken.pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.flatMap((token) => token.pipe(api(declared), fetchBytes)),
  );

const download = (declared: Declared): Effect.Effect<Uint8Array, VpToolsError, DownloadServices> =>
  Effect.firstSuccessOf([
    codeload(declared).pipe(fetchBytes),
    fromApi(declared),
    fromGit(declared),
  ]).pipe(Effect.mapError(toolFailed(`downloading ${declared.repository}`)));

/** @internal */
export const downloadEntries = (
  declared: Declared,
): Effect.Effect<readonly TarEntry[], VpToolsError, DownloadServices> =>
  download(declared).pipe(Effect.flatMap(readTarGz), Effect.map(Arr.map(withoutTopDirectory)));
