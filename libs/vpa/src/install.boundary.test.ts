import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  Cause,
  Effect,
  Exit,
  Option,
  FileSystem,
  Layer,
  Path,
  PlatformError,
  Ref,
  Schema,
} from "effect";
import { FetchHttpClient } from "effect/http";

import { defineInstaller } from "./define-tool/index.ts";
import type { InstallServices } from "./define-tool/index.ts";
import { checksFailed } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import { installIn } from "./install.ts";

/** @hime5 vpa.test.install.installs */
type Installs = Readonly<Record<string, Effect.Effect<void, ToolError>>>;

/** @hime5 vpa.test.install.installed */
interface Installed {
  readonly ran: readonly string[];
  readonly exit: Exit.Exit<void, ToolError>;
}

/** @hime5 vpa.test.install.all */
const ALL = ["first", "second", "third"];

/** @hime5 vpa.test.install.no-network */
const NO_NETWORK = checksFailed("ネットワークが無い\nあとで動かす");

/** @hime5 vpa.test.install.no-permission */
const NO_PERMISSION = PlatformError.systemError({
  _tag: "PermissionDenied",
  module: "FileSystem",
  method: "makeDirectory",
  pathOrDescriptor: "/opt/words",
});

const installed: (
  installs: Installs,
  config?: string,
) => Effect.Effect<Installed, never, InstallServices> = Effect.fn(
  function* installed(
    installs: Installs,
    config = "export default { first: {}, second: {}, third: {} };\n",
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const names = yield* Ref.make<readonly string[]>([]);
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-install-" });
    yield* fs.writeFileString(path.join(root, "vite.config.ts"), config);
    yield* Effect.forEach(
      ALL,
      (key) =>
        Effect.sync(() =>
          defineInstaller({
            key,
            manifest: { name: `@own/${key}-tool`, version: "1.0.0" },
            settings: Schema.Struct({}),
            install: () =>
              Ref.update(names, Arr.append(key)).pipe(Effect.andThen(installs[key] ?? Effect.void)),
          }),
        ),
      { concurrency: 1, discard: true },
    );
    const exit = yield* Effect.exit(installIn(root));
    const ran = yield* Ref.get(names);
    return { ran, exit };
  },
  Effect.scoped,
  Effect.orDie,
);

/** @hime5 vpa.test.install.failed */
interface Failed extends Pick<Installed, "ran"> {
  readonly error: Option.Option<ToolError>;
}

const failed = ({ ran, exit }: Installed): Failed => ({ ran, error: Exit.findErrorOption(exit) });

layer(Layer.merge(platformLayer, FetchHttpClient.layer))("installIn", (it) => {
  it.effect("runs the installs after one that fails, and names the tool that failed", () =>
    Effect.gen(function* oneFails() {
      const got = yield* installed({ first: Effect.fail(NO_NETWORK) });
      deepStrictEqual(failed(got), {
        ran: ALL,
        error: Option.some(checksFailed("first-tool: ネットワークが無い\n  あとで動かす")),
      });
    }),
  );

  it.effect("names the tool of every failure, whatever kind of failure it is", () =>
    Effect.gen(function* allFail() {
      const got = yield* installed({
        first: Effect.fail(NO_PERMISSION),
        second: Effect.die(new TypeError("no such field")),
        third: Effect.fail(NO_NETWORK),
      });
      deepStrictEqual(failed(got), {
        ran: ALL,
        error: Option.some(
          checksFailed(
            `first-tool: ${NO_PERMISSION.message}\nsecond-tool: TypeError: no such field\nthird-tool: ネットワークが無い\n  あとで動かす`,
          ),
        ),
      });
    }),
  );

  it.effect("names the tool that vite.config.ts imports without settings for it", () =>
    Effect.gen(function* noSettings() {
      const got = yield* installed({}, "export default { first: {}, third: {} };\n");
      deepStrictEqual(failed(got), {
        ran: ["first", "third"],
        error: Option.some(checksFailed("second-tool: vite.config.ts に second の設定が無い")),
      });
    }),
  );

  it.effect("starts no other install after an interrupt", () =>
    Effect.gen(function* interrupted() {
      const { ran, exit } = yield* installed({ second: Effect.interrupt });
      deepStrictEqual(ran, ["first", "second"]);
      assertTrue(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause));
    }),
  );
});
