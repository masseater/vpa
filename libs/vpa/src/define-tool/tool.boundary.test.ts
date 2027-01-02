import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { expectTypeOf, layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import { Effect, FileSystem, Path, Result, Schema } from "effect";
import type { Scope } from "effect";

import { configMissing } from "#/errors.ts";

import { defineInstaller, defineTool } from "./tool.ts";
import type { ToolServices } from "./tool.ts";

/** @hime5 vpa.test.tool.installed */
interface Installed {
  readonly root: string;
  readonly module: string;
}

const installed: (
  bin: Readonly<Record<string, string>>,
) => Effect.Effect<Installed, never, Scope.Scope | ToolServices> = Effect.fn(function* installed(
  bin: Readonly<Record<string, string>>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-tool-" });
  const manifest = toJson({ name: "@own/kit", version: "1.0.0", bin });
  yield* fs.writeFileString(path.join(root, "package.json"), manifest);
  yield* fs.makeDirectory(path.join(root, "dist"));
  const { href } = yield* path.toFileUrl(path.join(root, "dist", "index.mjs"));
  return { root, module: href };
}, Effect.orDie);

const kitFrom = ({ module }: Installed): ReturnType<typeof defineTool<"kit", unknown, unknown>> =>
  defineTool({
    key: "kit",
    manifest: { name: "@own/kit", version: "1.0.0", bin: { kit: "./bin/kit.ts" } },
    module,
    settings: Schema.Unknown,
    takes: "nothing",
    fixes: false,
    check: () => Effect.succeed({ findings: [] }),
  });

/** @hime5 vpa.test.tool.published-bin */
const pointsAtTheInstalledBin = Effect.gen(function* pointsAtTheInstalledBin() {
  const path = yield* Path.Path;
  const kit = yield* installed({ kit: "./dist/kit.mjs" });
  const { task } = kitFrom(kit);
  deepStrictEqual(task.command, `node "${path.join(kit.root, "dist", "kit.mjs")}"`);
});

/** @hime5 vpa.test.tool.other-bin */
const namesTheMissingBin = Effect.gen(function* namesTheMissingBin() {
  const path = yield* Path.Path;
  const kit = yield* installed({ "kit-check": "./dist/kit.mjs" });
  const tool = kitFrom(kit);
  const manifest = path.join(kit.root, "package.json");
  deepStrictEqual(tool.name, "kit");
  deepStrictEqual(
    Result.try(() => tool.task),
    Result.fail(
      configMissing(
        `${manifest} の bin に kit が無い。"bin": { "kit": "<コマンドのファイル>" } を書く`,
      ),
    ),
  );
});

layer(platformLayer)("defineTool", (it) => {
  it.effect(
    "runs the bin that the installed package.json names, not the one of the bundled manifest",
    () => pointsAtTheInstalledBin,
  );

  it.effect("names the bin to write when only the task of a tool without it is read", () =>
    namesTheMissingBin.pipe(Effect.orDie),
  );
});

layer(platformLayer)("defineInstaller", (it) => {
  it.effect("gives no task, because there is no check that it could run", () =>
    Effect.sync(() => {
      const settings = Schema.Struct({});
      const tool = defineInstaller({
        key: "fetcher",
        manifest: { name: "@own/fetcher", version: "1.0.0" },
        settings,
        install: () => Effect.void,
      });

      expectTypeOf(tool).not.toHaveProperty("task");

      deepStrictEqual(tool, { key: "fetcher", name: "fetcher", settings });
    }),
  );
});
