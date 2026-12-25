# Task: pin the .NET SDK

The repository needs the .NET SDK 11.0.100 on Linux x64 and Apple silicon Macs, from `https://builds.dotnet.microsoft.com/dotnet/Sdk/<version>/`, where the archives are named `dotnet-sdk-<version>-linux-x64.tar.gz` and `dotnet-sdk-<version>-osx-arm64.tar.gz`. `vp exec dotnet` must find it after an install, and its checksum must be pinned.

## Check

A solution is the `dependencies` key of `vite.config.ts`. [The check](../../../src/install-tools/skill-tasks.boundary.test.ts) loads the solution's `vite.config.ts`, then decodes and plans the key the way `vpa install` does, and expects the Linux plan to download `https://builds.dotnet.microsoft.com/dotnet/Sdk/11.0.100/dotnet-sdk-11.0.100-linux-x64.tar.gz` and link `dotnet`, and Windows to skip the tool. It also confirms that a key without `assets`, or with `bin` as a string, fails, and that a `sha256` which leaves out a platform of `assets` fails on Linux too.
