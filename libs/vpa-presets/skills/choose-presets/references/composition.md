# How presets are composed

The `presets` and the direct settings of all configs are read as demands: who asks, for what reason, in which place of the config, for which files, for which value. The settings follow from the set of demands. Writing them in another order or giving a config twice changes neither the settings nor the text of an error. Every demand that stands holds for every file in the settings that come out, or no settings come out; nothing is dropped in silence.

## What can be written

A config is read as plain objects: the config itself, `presets`, `except`, what stands under the name of a preset and under a reason, the parts of a preset, and each object under the key of a tool. In the last one, `rules` is a plain object, `extends` is a text or a list of texts and further such objects, and `overrides`, `bannedDependencies` and `ignoreDependencies` are lists. An override is a plain object with `files` and `rules`, and asks for nothing with an empty `files`. In `lint` it can have `excludeFiles` too; no other tool reads that, so there a later override gives the value for the files that are left out. `bannedFiles` is a plain object with `files` and, where wanted, `excludeFiles`. Anything else in these places, such as a promise or a list of preset names, is an error that names the place and what is written there. The value of a rule and every other field go to the tool as they are, and the tool judges them.

## What stands

- The presets of the catalog and of a config with `isDistributor: true` decide first. What a repository writes is judged against the result.
- The value of a rule is one whole of strength and options. Within one preset a later override replaces an earlier one.
- Two values for the same place and file are a contradiction, and so are two choices of parameters for one preset in the same directory. An exception settles it: the exception of a preset replaces what the parts of the named preset ask for, with `"*"` those of every preset; the exception of a repository replaces everything the named preset asks for, and the parts of its own `local/` presets. An exception counts only where what it names asks for something in the same place.
- The seven `lint.categories` at `"error"` ask for every rule that is not of a `jsPlugins` plugin, and give way to any other value.
- Lists are unions. In a list whose name begins with `ignore`, what a preset does not list is not left out: every preset that writes in the same place claims it, so an addition needs an exception.

## What a line of a repository can be

The first that fits decides:

| Line                                                                                                                                                                              | Result                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Changes nothing: it is empty beside a preset or in an exception, what it replaces has this value already, or the preset that it names asks for nothing there                      | Error, remove the line                                  |
| Turns a rule or a category off or into a warning, or gives another value than a preset in a place other than `rules`, `fallow.bannedDependencies` and `fallow.ignoreDependencies` | Error that no exception helps                           |
| Differs from a preset that no exception of the repository names                                                                                                                   | Error with the exception to write                       |
| Written directly in `fmt`, in `bannedFiles` or in a key where a preset writes rules                                                                                               | Error with the `local/` preset to write                 |
| Written in a workspace, although it counts for the whole repository and the root does not say it                                                                                  | Error, move it to the root                              |
| Anything else                                                                                                                                                                     | Counts, from a workspace for the files in its directory |

A line replaces the line before it in the same place, and where there is none, what the presets and the named `local/` presets ask for. The lines that one place writes for one rule move together: the text to write holds all of them, and the exception names every preset that asks for another value in their files. Where a line also has to beat a `local/` preset, the exception of that preset stays as it is, beside the one for the preset it does not name yet.

`fallow.ignoreDependencies` is the one list that a workspace may add to although it counts for the whole repository.

The errors about one place come out one kind at a time, so that following the first one never leads into a second one that it could have avoided: refusals, contradictions of presets, contradictions among the lines of the repository, lines without effect, lines that belong to the root, exceptions and `local/` presets to write.

## What comes out

The settings are written so that the reader of the key arrives at the values: what gives way first, then parts, then exceptions, then the repository. What presets ask for in a linter built on vpa-lintframe (`fu4`, `h56m`, `hime5`, `wism`, `y8`) becomes a layer under `extends`, and the repository's own lines stay at the top. A bare `"error"` over a line with options is refused, because Oxlint forgets the options there and vpa-lintframe keeps them.

## Globs

A glob is `**`, or has a slash and consists of names, `*`, `**` as a whole segment and `{a,b}`. Every reader of the settings understands these in the same way; everything else is refused.

A contradiction is found in files that do not exist yet, once for each combination of globs that a file can meet, and names an example, with a plain name where there is one. Globs that can meet in more than 5,000 ways are refused.
