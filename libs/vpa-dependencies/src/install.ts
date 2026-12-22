import type { defineTool } from "@r_masseater/vpa";
import { Console, Effect, Option } from "effect";

import { installLinuxPackages } from "./install-linux-packages/index.ts";
import { installTools } from "./install-tools/index.ts";
import type { Settings } from "./settings.ts";

type InstallRun = NonNullable<
  Parameters<typeof defineTool<string, Settings, unknown>>[0]["install"]
>;

/** @internal */
export const install: InstallRun = ({ root, settings }) =>
  Effect.gen(function* all() {
    const packages = yield* installLinuxPackages(root);
    yield* Option.match(packages, {
      onNone: () => Effect.void,
      onSome: (count) => Console.log(`Installed ${String(count)} apt packages`),
    });
    const tools = yield* installTools(root, settings);
    yield* Option.match(tools, {
      onNone: () => Effect.void,
      onSome: (count) => Console.log(`Linked ${String(count)} tools into node_modules/.bin`),
    });
  });
