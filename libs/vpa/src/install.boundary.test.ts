import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Cause, Effect, Exit, FileSystem, Layer, Path, Ref, Schema } from "effect";
import { FetchHttpClient } from "effect/http";

import { checksFailed } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import { installIn } from "./install.ts";
import { defineTool } from "./tool.ts";
import type { InstallServices } from "./tool.ts";

/** @hime5 vpa.test.install.installs */
type Installs = Readonly<Record<string, Effect.Effect<void, ToolError>>>;

/** @hime5 vpa.test.install.installed */
interface Installed {
  readonly ran: readonly string[];
  readonly exit: Exit.Exit<void, ToolError>;
}

/** @hime5 vpa.test.install.no-network */
const NO_NETWORK = checksFailed("words: no network");

/** @hime5 vpa.test.install.no-space */
const NO_SPACE = checksFailed("words: no space");

const installed = (installs: Installs): Effect.Effect<Installed, never, InstallServices> =>
  Effect.gen(function* installOf() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const names = yield* Ref.make<readonly string[]>([]);
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-install-" });
    yield* fs.writeFileString(
      path.join(root, "vite.config.ts"),
      "export default { first: {}, second: {}, third: {} };\n",
    );
    yield* Effect.forEach(
      ["first", "second", "third"],
      (key) =>
        Effect.sync(() =>
          defineTool({
            key,
            manifest: { name: key, version: "1.0.0" },
            module: import.meta.url,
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
  }).pipe(Effect.scoped, Effect.orDie);

layer(Layer.merge(platformLayer, FetchHttpClient.layer))("installIn", (it) => {
  it.effect("runs the installs after one that fails, and gives its failure as it is", () =>
    Effect.gen(function* oneFails() {
      const got = yield* installed({ first: Effect.fail(NO_NETWORK) });
      deepStrictEqual(got, { ran: ["first", "second", "third"], exit: Exit.fail(NO_NETWORK) });
    }),
  );

  it.effect("names every failure when several installs fail", () =>
    Effect.gen(function* twoFail() {
      const got = yield* installed({
        first: Effect.fail(NO_NETWORK),
        third: Effect.fail(NO_SPACE),
      });
      deepStrictEqual(got, {
        ran: ["first", "second", "third"],
        exit: Exit.fail(checksFailed("words: no network\nwords: no space")),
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
