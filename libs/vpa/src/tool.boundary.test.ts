import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import { Effect, FileSystem, Path, Schema } from "effect";

import { defineTool } from "./tool.ts";

/** @hime5 vpa.test.tool.published-bin */
const pointsAtTheInstalledBin = Effect.gen(function* pointsAtTheInstalledBin() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-tool-" });
  yield* fs.writeFileString(
    path.join(root, "package.json"),
    toJson({ name: "@own/kit", version: "1.0.0", bin: { kit: "./dist/kit.mjs" } }),
  );
  yield* fs.makeDirectory(path.join(root, "dist"));
  const module = yield* path.toFileUrl(path.join(root, "dist", "index.mjs"));
  const { task } = defineTool({
    key: "kit",
    manifest: { name: "@own/kit", version: "1.0.0", bin: { kit: "./bin/kit.ts" } },
    module: module.href,
    settings: Schema.Struct({}),
  });
  deepStrictEqual(task.command, `node ${path.join(root, "dist", "kit.mjs")}`);
});

layer(platformLayer)("defineTool", (it) => {
  it.effect(
    "runs the bin that the installed package.json names, not the one of the bundled manifest",
    () => pointsAtTheInstalledBin,
  );
});
