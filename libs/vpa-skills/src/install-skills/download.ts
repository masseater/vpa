import { run } from "@r_masseater/node-repo/process";
import { afterFirstSegment } from "@r_masseater/quinvaro";
import { toolFailed } from "@r_masseater/vpa";
import { fetchBytes, readTarGz } from "@r_masseater/vpa/download";
import { Array as Arr, Config, Effect, FileSystem, Option, Path, Redacted } from "effect";
import type { Cause, PlatformError } from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient, HttpClientError } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import type { TarEntry } from "./skill-files.ts";

type VpaError = ReturnType<ReturnType<typeof toolFailed>>;

/**
 * @hime5 vpa-skills.download.pin
 * @internal
 */
export interface Pin {
  readonly repository: string;
  readonly commit: string;
}

/** @hime5 vpa-skills.download.git-services */
type GitServices = FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 vpa-skills.download.git-error */
type GitError = Effect.Error<ReturnType<typeof run>> | PlatformError.PlatformError;

/**
 * @hime5 vpa-skills.download.download-services
 * @internal
 */
export type DownloadServices = GitServices | HttpClient.HttpClient;

/** @hime5 vpa-skills.download.never-ask */
const NEVER_ASK = { GIT_TERMINAL_PROMPT: "0" };

/** @hime5 vpa-skills.download.as-committed */
const AS_COMMITTED = ["-c", "core.autocrlf=false", "-c", "core.eol=lf"];

/** @hime5 vpa-skills.download.github-token */
const githubToken: Effect.Effect<Option.Option<Redacted.Redacted>> = Config.option(
  Config.Redacted("GITHUB_TOKEN"),
).pipe(Effect.orElseSucceed(Option.none));

const fromCodeload = ({
  repository,
  commit,
}: Pin): Effect.Effect<Uint8Array, HttpClientError.HttpClientError, HttpClient.HttpClient> =>
  fetchBytes(HttpClientRequest.get(`https://codeload.github.com/${repository}/tar.gz/${commit}`));

const fromApi = ({
  repository,
  commit,
}: Pin): Effect.Effect<
  Uint8Array,
  Cause.NoSuchElementError | HttpClientError.HttpClientError,
  HttpClient.HttpClient
> =>
  Effect.gen(function* fetchTarball() {
    const found = yield* githubToken;
    const token = yield* Effect.fromOption(found);
    return yield* HttpClientRequest.get(
      `https://api.github.com/repos/${repository}/tarball/${commit}`,
    ).pipe(HttpClientRequest.bearerToken(Redacted.value(token)), fetchBytes);
  });

const fromGit = ({ repository, commit }: Pin): Effect.Effect<Uint8Array, GitError, GitServices> =>
  Effect.gen(function* fetchCommit() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped();
    const archive = path.join(directory, "skills.tar.gz");
    const own = `--git-dir=${path.join(directory, "repository")}`;
    const url = `https://github.com/${repository}.git`;
    yield* Effect.forEach(
      [
        ["init", "--quiet"],
        ["fetch", "--quiet", "--depth=1", url, commit],
        [...AS_COMMITTED, "archive", "--prefix=archive/", `--output=${archive}`, "FETCH_HEAD"],
      ],
      (args) => run("git", [own, ...args], { cwd: directory, env: NEVER_ASK }),
      { concurrency: 1, discard: true },
    );
    return yield* fs.readFile(archive);
  }).pipe(Effect.scoped);

const withoutTopDirectory = ({ header, bytes }: TarEntry): TarEntry => ({
  header: { ...header, path: afterFirstSegment(header.path) },
  bytes,
});

/** @internal */
export const downloadEntries = (
  pin: Pin,
): Effect.Effect<readonly TarEntry[], VpaError, DownloadServices> =>
  Effect.firstSuccessOf([
    fromCodeload(pin).pipe(Effect.flatMap(readTarGz)),
    fromApi(pin).pipe(Effect.flatMap(readTarGz)),
    fromGit(pin).pipe(Effect.flatMap(readTarGz)),
  ]).pipe(
    Effect.mapBoth({
      onFailure: toolFailed(`downloading ${pin.repository}`),
      onSuccess: Arr.map(withoutTopDirectory),
    }),
  );
