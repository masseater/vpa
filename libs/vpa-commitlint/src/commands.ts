import type { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import type { Settings } from "./settings.ts";

type Definition = Parameters<typeof defineTool<string, Settings, unknown>>[0];

type ToolCommand = NonNullable<Definition["commands"]>[string];

/** @hime5 vpa-commitlint.commands.load-checks */
const loadChecks = Effect.promise(() => import("./commit-checks.ts"));

/** @internal */
export const commitlintCheck: Definition["check"] = (context) =>
  loadChecks.pipe(Effect.flatMap(({ lintRange }) => lintRange(context)));

/** @internal */
export const COMMANDS: Readonly<Record<"file" | "message", ToolCommand>> = {
  file: {
    description: "Lints the commit message in a file (commit-msg)",
    takes: { name: "file", description: "The file that holds the message, as Git passes it" },
    fixes: false,
    run: (context) => loadChecks.pipe(Effect.flatMap(({ lintFile }) => lintFile(context))),
  },
  message: {
    description: "Lints a message given as an argument",
    takes: { name: "message", description: "The whole message as one quoted argument" },
    fixes: false,
    run: (context) => loadChecks.pipe(Effect.flatMap(({ lintText }) => lintText(context))),
  },
};
