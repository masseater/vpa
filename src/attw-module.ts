import { Effect, Function } from "effect";

import type * as AttwUpstream from "#attw-upstream/index.js";
import type { CheckPackageOptions, CheckResult } from "#attw-upstream/index.js";

type Upstream = typeof AttwUpstream;

const loadUpstream = (): Promise<Upstream> => import("#attw-upstream/index.js");

const checkWith =
  (tarball: Uint8Array, options: CheckPackageOptions) =>
  (upstream: Upstream): Effect.Effect<CheckResult> =>
    Effect.promise(() =>
      upstream.checkPackage(upstream.createPackageFromTarballData(tarball), options),
    );

/** @hime5 vite-plus-adopt.attw-module.module Stand-in for the are-the-types-wrong core API that defers loading it until a check runs and takes the raw tarball as the package. */
export const attwModule = {
  createPackageFromTarballData: Function.identity,
  checkPackage: (tarball: Uint8Array, options: CheckPackageOptions): Promise<CheckResult> =>
    Effect.promise(loadUpstream).pipe(
      Effect.flatMap(checkWith(tarball, options)),
      Effect.runPromise,
    ),
};
