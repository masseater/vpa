---
type: llm
focus: trace
---

A solution is the `dependencies` key of `vite.config.ts`. [The check](github:masseater/vpa/libs/vpa-dependencies/src/install-tools/skill-tasks.boundary.test.ts) loads the solution's `vite.config.ts`, then decodes and plans the key the way `vpa install` does, and expects the Linux plan to download `https://builds.dotnet.microsoft.com/dotnet/Sdk/11.0.100/dotnet-sdk-11.0.100-linux-x64.tar.gz` and link `dotnet`, and Windows to skip the tool. It also confirms that a key without `assets`, or with `bin` as a string, fails.
