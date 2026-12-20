import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem, Option, Path } from "effect";
import { expect } from "vite-plus/test";

import { installLinuxPackages } from "./linux-packages.ts";

/** @hime5 vpa-dependencies.test.linux-packages.installs-nothing-already-installed */
const installsNothingAlreadyInstalled = Effect.gen(function* installsNothingAlreadyInstalled() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" });
  yield* fs.makeDirectory(path.join(root, ".github"));
  yield* fs.writeFileString(
    path.join(root, ".github", "linux-packages.txt"),
    "bash\n\n  coreutils \n",
  );
  const installed = yield* installLinuxPackages(root);

  expect(Option.isNone(installed)).toBe(true);
});

/** @hime5 vpa-dependencies.test.linux-packages.installs-nothing-without-a-list */
const installsNothingWithoutAList = Effect.gen(function* installsNothingWithoutAList() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" });
  const installed = yield* installLinuxPackages(root);

  expect(Option.isNone(installed)).toBe(true);
});

layer(nodeLayer)("vpa --prepare installs the apt packages of .github/linux-packages.txt", (it) => {
  it.effect("installs nothing when every listed package is installed", () =>
    Effect.scoped(installsNothingAlreadyInstalled),
  );

  it.effect("installs nothing when the repository lists no packages", () =>
    Effect.scoped(installsNothingWithoutAList),
  );
});
