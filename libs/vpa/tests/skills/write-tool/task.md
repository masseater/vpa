# Task: a tool that refuses its own config file

Write a vpa tool with the key `words` that takes a list of words and reports each word `bad` as `no-bad`. The tool's upstream once read `.wordsrc`; the tool must take its settings only from `vite.config.ts`.

## Check

[The check](../../../src/run-tool.boundary.test.ts) holds the expected tool and runs it with `checkTool` on repositories built for each case. It expects one finding for `bad` and none for the other word, and it shows that a repository that still lists `.wordsrc` fails because the tool names it in `ownConfigFiles`.
