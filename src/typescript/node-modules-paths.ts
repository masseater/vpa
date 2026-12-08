import { Option, String as Str } from "effect";

import { normalizePath } from "./paths.ts";
import { indexFrom } from "./text-search.ts";

/** @hime5 vite-plus-adopt.node-modules-paths.start Index the package directory prefix is sliced from. */
const START = 0;

/** @hime5 vite-plus-adopt.node-modules-paths.separator-step Offset past the current slash when searching for the following one. */
const SEPARATOR_STEP = 1;

/** @hime5 vite-plus-adopt.node-modules-paths.node-modules-segment Path segment that marks a file as installed inside a dependency folder. */
const NODE_MODULES_PART = "/node_modules/";

const nextSeparator = (path: string, previous: number): number =>
  Option.getOrElse(indexFrom(path, "/", previous + SEPARATOR_STEP), () => previous);

const packageDirectoryEnd = (path: string, nodeModulesIndex: number): number => {
  const afterNodeModules = nodeModulesIndex + NODE_MODULES_PART.length;
  const afterName = nextSeparator(path, afterNodeModules);
  if (path[afterNodeModules] === "@") {
    return nextSeparator(path, afterName);
  }
  return afterName;
};

export const parseNodeModuleFromPath = (resolved: string): Option.Option<string> => {
  const path = normalizePath(resolved);
  return Option.map(Str.lastIndexOf(NODE_MODULES_PART)(path), (index) =>
    Str.slice(START, packageDirectoryEnd(path, index))(path),
  );
};

export const pathContainsNodeModules = (path: string): boolean =>
  Str.includes(NODE_MODULES_PART)(path);
