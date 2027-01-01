---
name: write-tool
description: Use when writing a tool that sits in the vite.config.ts of a Vite+ repository through @r_masseater/vpa, such as a linter, a check that wraps an existing CLI or library, or an install step, so that it takes its settings from one top-level key, reports findings in the shared Oxlint-like output and fails on the same rules as every vpa tool. Covers defineTool, the settings schema and the key's type, check, commands, cli, install, the binary with commandOf, and testing with checkTool and installIn.
---

# write-tool

A tool package declares its key's type and calls `defineTool` once. vpa then decodes the settings, refuses config files outside `vite.config.ts`, runs the check, refuses an empty run and prints the findings. The tool imports `@r_masseater/vpa` and no other tool.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Declare the settings and the key. The key must not be one of Vite+'s.

   ```ts
   import { Schema } from "effect";

   export const SettingsSchema = Schema.Struct({
     words: Schema.optional(Schema.Array(Schema.String)),
   });

   declare module "vite" {
     interface UserConfig {
       readonly words?: typeof SettingsSchema.Encoded;
     }
   }
   ```

2. Define the tool in the package's entry. `manifest` and `module` let vpa find the package's binary for `task`.

   ```ts
   import { defineTool } from "@r_masseater/vpa";

   import manifest from "#package.json" with { type: "json" };

   import { check } from "./check.ts";
   import { SettingsSchema } from "./settings.ts";

   const WORDS = defineTool({
     key: "words",
     manifest,
     module: import.meta.url,
     settings: SettingsSchema,
     ownConfigFiles: ["**/.wordsrc*"],
     takes: "pathspecs",
     fixes: false,
     check,
   });

   export const words = (): typeof WORDS => WORDS;
   ```

   `takes` says what the command accepts after its name: `"pathspecs"`, `"nothing"`, or one argument as `{ name, description, default }`. `fixes` says whether it has `--fix`. `--help` shows what they declare, and the command refuses the rest.

3. Turn the definition into a command, and start it from a binary listed under `bin` of `package.json`. `start` gives the binary its options, traces and exit codes, and needs the peers of `@r_masseater/node-repo`, so add those to the tool's `peerDependencies` and `devDependencies`.

   ```ts
   import { commandOf } from "@r_masseater/vpa/run";

   import { words } from "./index.ts";

   export const command: ReturnType<typeof commandOf> = commandOf(words());
   ```

   ```ts
   #!/usr/bin/env node
   import { start } from "@r_masseater/node-repo/command";

   import manifest from "#package.json" with { type: "json" };

   start(manifest, import("#/command.ts"));
   ```

## Core Patterns

### The check

`check` receives the root, the decoded settings, the pathspecs given on the command line as `arguments`, and the files that `vite.config.ts` was loaded from as `configFiles`. `listGitFiles(root, pathspecs)` returns the files to look at: those that Git tracks or would add, without deleted files, links to a directory or to nothing and nested repositories. An empty list of pathspecs means no limit, so `listGitFiles(root, [])` returns every file, and a settings field that becomes pathspecs must refuse an empty list. The pathspecs in `arguments` only limit the check: inspect the files that the settings and the arguments both select. A tool that keeps results between runs keeps none while `linked` is true, because the tool then runs from its own repository and changes without a new version. `check` returns an `Outcome`: the `findings`, plus what it looked at as `files`, `packages` or `commits`, and the number of `rules`. The summary line prints them, and vpa fails the run when `files`, `packages` or `rules` is 0, so report them whenever the tool knows them. No commits is no failure, because a branch may have none of its own. Each finding carries `rule`, `file`, and `line` and `column` when it has a place. vpa prints that line from the file on disk; a tool that read something else, such as a file in a commit, gives the text of the line as `excerpt`.

### Fixes

A finding whose correction is certain also carries `fix: { start, end, text }`: `text` replaces what is between `start` and `end`, which count UTF-16 units in the text of `file` without its byte order mark. `<tool> --fix`, and `fixTool` in a test, writes the fixes and checks again until none applies, at most 10 times, and prints the findings that are left. A tool that takes pathspecs gets only the files that the last fixes changed as `arguments` of these later checks, and then a last check of all that the command line asked for. A check that reads the whole repository whatever its `arguments` are returns `readsWholeRepository: true` in the `Outcome`, and every check then covers everything, because a few files cost it as much. When fixes overlap or touch, the first one is written and the others wait for the next check. A file that changed since the check began is left alone and checked again, and a file that Git does not list is never written. Without `--fix`, the message of such a finding says that `--fix` corrects it. Leave `fix` out when a person must choose between corrections.

### Rules

A tool whose settings turn rules on and off also gives `rules`, which takes the same context as `check` and returns `{ id, description, files, count }` for each rule that is on: `files` are the globs it applies to and `count` is how many files they pick. `<tool> --rules` prints them and checks nothing. A linter on <skill:@r_masseater/vpa-lintframe#write-linter> passes `linter.rules`.

### Commands and installs

`commands` maps a subcommand to a description, `takes`, `fixes` and a run with the same context as `check`; its findings print the same way. A subcommand that is not a check, such as a converter or a language server, goes in `cli`: it receives the root command and the subcommands built from `commands`, and returns the command line, usually `command.pipe(Command.withSubcommands([...commands, convert]))` with `Command` from `effect/cli`. Its errors must be a `ToolError` (map others with `toolFailed`), so the binary fails like every other tool. When it needs its settings, it loads them with `loadConfig(root, key)`, which lets the config leave the other keys out. A tool that only installs is defined with `defineInstaller`, which takes `key`, `manifest`, `settings` and `install` and gives no `task`; `vpa install` runs it with the settings of its key and fails when the key is absent. When one install fails, `vpa install` still runs the others and then fails with every message, each under the name of its tool. An install that puts a link in place uses `placeLink(target, link)` from `@r_masseater/vpa/download`: runs at the same time never see the link missing, and a real directory in the way fails. On Windows it makes a junction, so `target` is the absolute path of a directory there, and the link is missing for an instant.

### Tests

Import the tool in the test to register it, write a `vite.config.ts` with plain settings into a temporary Git repository, and run `checkTool(tool, root)` from `@r_masseater/vpa/run` or `installIn(root)` from `@r_masseater/vpa`. `fixTool(tool, root)` from the same module writes the fixes too, and `checkSettings(tool, { root, settings, selected })` takes the settings as values, without a `vite.config.ts`. `checkTool`, `fixTool` and `installIn` go through the same decoding and refusals as the binaries.

## Common Mistakes

- **Importing another tool.** A tool may import only `@r_masseater/vpa` and its subpaths. Shared code goes into vpa when every tool needs it, and into the tool otherwise.
- **Printing findings yourself.** Return them in the `Outcome`; vpa prints them and sets the exit code.
- **Reading a config file of the upstream tool.** List such files in `ownConfigFiles` (and `package.json` fields in `ownManifestKeys`) so vpa refuses them, and pass the settings to the upstream tool directly.

## Completion

- `checkTool` returns the expected findings for a broken fixture and none for a clean one.
- Running the binary in a repository that lists the tool's task prints the summary line.

## 出典

- [tool.ts](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa/src/tool.ts)
- [run-tool.ts](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa/src/run-tool.ts)
- [install.ts](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa/src/install.ts)
- [vpa-fallow index.ts](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa-fallow/src/index.ts)
