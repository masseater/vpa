import { Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";
import { Command, Flag } from "effect/cli";
import type { ChildProcessSpawner } from "effect/process";

import { addonFileOf } from "./addon/index.ts";
import { BLOOD_MANIFEST, buildPackage } from "./blood.ts";
import { buildCrate } from "./cargo.ts";

/** @hime5 vpa-lintframe.build-addon.output */
const OUTPUT = { dev: "native", release: "native/release" } as const;

/** @hime5 vpa-lintframe.build-addon.addon-build */
interface AddonBuild {
  readonly crate: string;
  readonly profile: keyof typeof OUTPUT;
}

/** @hime5 vpa-lintframe.build-addon.failure */
type Failure = Effect.Error<ReturnType<typeof buildCrate>> | PlatformError.PlatformError;

/** @hime5 vpa-lintframe.build-addon.services */
type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path;

const builtInto = (
  manifest: string,
  addon: string,
  release: boolean,
): Effect.Effect<void, Failure, Services> =>
  Effect.gen(function* buildInto() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (path.basename(manifest) === BLOOD_MANIFEST) {
      yield* buildPackage({ directory: path.dirname(manifest), output: addon, release });
      return;
    }
    const built = yield* buildCrate({ manifest, release });
    yield* fs.copyFile(built, addon);
  });

const build = Effect.fnUntraced(function* build({ crate, profile }: AddonBuild) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const packageDir = path.resolve(".");
  const real = yield* fs.realPath(path.resolve(crate));
  const output = path.join(packageDir, OUTPUT[profile]);
  yield* fs.makeDirectory(output, { recursive: true });
  const addon = path.join(output, addonFileOf(path.basename(packageDir)));
  yield* builtInto(real, addon, profile === "release");
});

/** @internal */
export const command: Command.Command<"build-addon", AddonBuild, object, Failure, Services> =
  Command.make(
    "build-addon",
    {
      crate: Flag.String("crate").pipe(
        Flag.withDefault("native/node/Cargo.toml"),
        Flag.withDescription(
          "The Cargo.toml of the crate, or the package.blood of the Blood package, that builds the addon",
        ),
      ),
      profile: Flag.Literals("profile", ["dev", "release"]).pipe(
        Flag.withDescription(
          "dev builds the addon that the package's checks and tests load, into native; release builds the optimised addon that is published, into native/release",
        ),
      ),
    },
    build,
  ).pipe(Command.withDescription("Builds the napi addon of the package in the current directory"));
