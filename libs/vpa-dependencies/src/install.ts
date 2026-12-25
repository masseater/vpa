import { checksFailed } from "@r_masseater/vpa";
import type { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Console, Effect, Function as Fn, Option, pipe } from "effect";

import { installLinuxPackages } from "./install-linux-packages/index.ts";
import type { InstallError, InstallServices } from "./install-tools/install-one.ts";
import { installTools } from "./install-tools/install-tools.ts";
import type { Settings } from "./settings.ts";

type InstallRun = NonNullable<
  Parameters<typeof defineTool<string, Settings, unknown>>[0]["install"]
>;

/** @hime5 vpa-dependencies.install.part */
type Part = Effect.Effect<void, InstallError, InstallServices>;

const unlessAnyFailed = (failures: readonly InstallError[]): Part =>
  Arr.match(failures, {
    onEmpty: () => Effect.void,
    onNonEmpty: (found) => {
      const messages = pipe(
        found,
        Arr.map(({ message }) => message),
      );
      return Effect.fail(checksFailed(Arr.join(messages, "\n")));
    },
  });

const packages = (root: string): Part =>
  installLinuxPackages(root).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.void,
        onSome: (count) => Console.log(`Installed ${String(count)} apt packages`),
      }),
    ),
  );

const tools = (root: string, settings: Settings): Part =>
  installTools(root, settings).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.void,
        onSome: ({ count, failures }) =>
          Console.log(`Linked ${String(count)} tools into node_modules/.bin`).pipe(
            Effect.andThen(unlessAnyFailed(failures)),
          ),
      }),
    ),
  );

/** @internal */
export const install: InstallRun = ({ root, settings }) =>
  Effect.gen(function* all() {
    const [, failures] = yield* Effect.partition(
      [packages(root), tools(root, settings)],
      Fn.identity,
      { concurrency: 1 },
    );
    yield* unlessAnyFailed(failures);
  });
