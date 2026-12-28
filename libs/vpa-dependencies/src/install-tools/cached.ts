import { localDirectory } from "@r_masseater/node-repo/local-state";
import { reasonOf } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { Effect, Path, PlatformError, String as Str } from "effect";
import type { HttpClient } from "effect/http";

import type { Archive } from "./download.ts";
import { unpackArchive } from "./extract.ts";
import type { ExtractError, ExtractServices } from "./extract.ts";
import type { Planned } from "./plan.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-dependencies.cached.install-services
 * @internal
 */
export type InstallServices = ExtractServices | HttpClient.HttpClient;

/**
 * @hime5 vpa-dependencies.cached.install-error
 * @internal
 */
export type InstallError = ExtractError | VpaError;

/** @hime5 vpa-dependencies.cached.short-hash */
const SHORT_HASH = 12;

/** @hime5 vpa-dependencies.cached.local-state-module */
const LOCAL_STATE_MODULE = "localState";

const isUnusableCache = (error: InstallError): error is PlatformError.PlatformError =>
  PlatformError.isPlatformError(error) && error.reason.module === LOCAL_STATE_MODULE;

const unkept =
  ({ name, version }: Pick<Planned, "name" | "version">, cache: string) =>
  (reason: unknown): VpaError =>
    checksFailed(
      `${name}@${version} cannot be kept under ${cache}, check that it is writable: ${reasonOf(reason)}`,
    );

/** @internal */
export const unpacked = (
  cache: string,
  { name, version, platform }: Planned,
  { sha256, bytes }: Archive,
): Effect.Effect<string, InstallError, InstallServices> =>
  Path.Path.pipe(
    Effect.flatMap((path) =>
      localDirectory({
        in: path.join(cache, name),
        name: `${version}-${platform}-${Str.takeLeft(SHORT_HASH)(sha256)}`,
        fill: (into) => bytes.pipe(Effect.flatMap(unpackArchive(into))),
      }),
    ),
    Effect.catchIf(isUnusableCache, (unusable) =>
      unusable.pipe(unkept({ name, version }, cache), Effect.fail),
    ),
    Effect.catchDefect((defect) => Effect.fail(unkept({ name, version }, cache)(defect))),
  );
