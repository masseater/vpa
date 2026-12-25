import { localDirectory } from "@r_masseater/node-repo/local-state";
import { reasonOf } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { Effect, Path } from "effect";
import type { HttpClient } from "effect/http";

import type { Archive } from "./download.ts";
import { unpackArchive } from "./extract.ts";
import type { ExtractError, ExtractServices } from "./extract.ts";
import { archiveDirectory } from "./plan.ts";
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

/** @internal */
export const unpacked = (
  cache: string,
  planned: Planned,
  { sha256, bytes }: Archive,
): Effect.Effect<string, InstallError, InstallServices> =>
  Path.Path.pipe(
    Effect.flatMap((path) =>
      localDirectory({
        in: path.join(cache, planned.name, sha256),
        name: archiveDirectory(planned),
        fill: (into) => bytes.pipe(Effect.flatMap(unpackArchive(into))),
      }),
    ),
    Effect.catchTag("PlatformError", (failure) =>
      Effect.fail(
        checksFailed(
          `${planned.name}@${planned.version} cannot be kept under ${cache}, check that it is writable and its disk has room: ${reasonOf(failure)}`,
        ),
      ),
    ),
  );
