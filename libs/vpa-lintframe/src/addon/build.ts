import { runMain } from "@r_masseater/node-repo/node-main";
import { Effect, FileSystem, Path } from "effect";
import { Command, Flag } from "effect/cli";

import manifest from "#package.json" with { type: "json" };

import { buildCrate } from "./cargo.ts";
import { addonFileOf } from "./target.ts";

/** @hime5 vpa-lintframe.addon.build.output */
const OUTPUT = { dev: "native", release: "native/release" } as const;

/** @hime5 vpa-lintframe.addon.build.addon-build */
interface AddonBuild {
  readonly crate: string;
  readonly profile: keyof typeof OUTPUT;
}

const build = Effect.fnUntraced(function* build({ crate, profile }: AddonBuild) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const packageDir = path.resolve(".");
  const real = yield* fs.realPath(path.resolve(crate));
  const built = yield* buildCrate({ manifest: real, release: profile === "release" });
  const output = path.join(packageDir, OUTPUT[profile]);
  yield* fs.makeDirectory(output, { recursive: true });
  const addon = addonFileOf(path.basename(packageDir));
  yield* fs.copyFile(built, path.join(output, addon));
});

/** @hime5 vpa-lintframe.addon.build.command */
const command = Command.make(
  "build-addon",
  {
    crate: Flag.String("crate").pipe(
      Flag.withDefault("native/node/Cargo.toml"),
      Flag.withDescription("The Cargo.toml of the crate that builds the addon"),
    ),
    profile: Flag.Literals("profile", ["dev", "release"]).pipe(
      Flag.withDescription(
        "dev builds the addon that the package's checks and tests load, into native; release builds the optimised addon that is published, into native/release",
      ),
    ),
  },
  build,
).pipe(Command.withDescription("Builds the napi addon of the package in the current directory"));

export const buildAddon = (): void => {
  command.pipe(Command.run({ version: manifest.version }), runMain("build-addon"));
};
