import { Effect, Function } from "effect";

import type * as AttwUpstream from "#attw-upstream/index.js";
import type { CheckPackageOptions, CheckResult } from "#attw-upstream/index.js";

/** Shape of the bundled are-the-types-wrong core module. */
type Upstream = typeof AttwUpstream;

/** Imports the bundled are-the-types-wrong core lazily, only when a package is checked. */
const loadUpstream = (): Promise<Upstream> => import("#attw-upstream/index.js");

/** Runs the upstream package check on a tarball with the given options. */
const checkWith =
  (tarball: Uint8Array, options: CheckPackageOptions) =>
  (upstream: Upstream): Effect.Effect<CheckResult> =>
    Effect.promise(() =>
      upstream.checkPackage(upstream.createPackageFromTarballData(tarball), options),
    );

/**
 * Stand-in for the are-the-types-wrong core API that defers loading it until a check runs and takes
 * the raw tarball as the package.
 * @hime5 vite-plus-adopt.attw-module.module
 */
export const attwModule = {
  createPackageFromTarballData: Function.identity,
  checkPackage: (tarball: Uint8Array, options: CheckPackageOptions): Promise<CheckResult> =>
    Effect.promise(loadUpstream).pipe(
      Effect.flatMap(checkWith(tarball, options)),
      Effect.runPromise,
    ),
};
