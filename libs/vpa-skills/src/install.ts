import { checksFailed } from "@r_masseater/vpa";
import type { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Console, Effect, pipe } from "effect";

import { installSkills } from "./install-skills/install-skills.ts";
import type { Linked } from "./install-skills/install-skills.ts";
import type { Settings } from "./settings.ts";

type InstallRun = NonNullable<
  Parameters<typeof defineTool<string, Settings, unknown>>[0]["install"]
>;

const messagesOf = ({ failures }: Linked): string =>
  pipe(
    failures,
    Arr.map(({ message }) => message),
    Arr.join("\n"),
  );

/** @internal */
export const install: InstallRun = ({ root, settings }) =>
  installSkills(root, settings).pipe(
    Effect.tap(({ count }) => Console.log(`Linked ${String(count)} skills into .agents/skills`)),
    Effect.filterOrFail(
      ({ failures }) => Arr.isReadonlyArrayEmpty(failures),
      (linked) => checksFailed(messagesOf(linked)),
    ),
    Effect.asVoid,
  );
