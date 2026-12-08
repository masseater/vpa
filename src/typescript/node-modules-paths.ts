import { Option, String as Str } from "effect";

import { normalizePath } from "./paths.ts";
import { indexFrom } from "./text-search.ts";

/**
 * Index the package directory prefix is sliced from.
 * @hime5 vite-plus-adopt.node-modules-paths.start
 */
const START = 0;

/**
 * Offset past the current slash when searching for the following one.
 * @hime5 vite-plus-adopt.node-modules-paths.separator-step
 */
const SEPARATOR_STEP = 1;

/**
 * Path segment that marks a file as installed inside a dependency folder.
 * @hime5 vite-plus-adopt.node-modules-paths.node-modules-segment
 */
const NODE_MODULES_PART = "/node_modules/";

/** Finds the slash after a position in a path, staying put when none follows. */
const nextSeparator = (path: string, previous: number): number =>
  Option.getOrElse(indexFrom(path, "/", previous + SEPARATOR_STEP), () => previous);

/**
 * Finds where the package folder ends after a node_modules segment, spanning two segments for a
 * scoped package.
 */
const packageDirectoryEnd = (path: string, nodeModulesIndex: number): number => {
  const afterNodeModules = nodeModulesIndex + NODE_MODULES_PART.length;
  const afterName = nextSeparator(path, afterNodeModules);
  if (path[afterNodeModules] === "@") {
    return nextSeparator(path, afterName);
  }
  return afterName;
};

/**
 * Extracts the directory of the installed package a resolved file belongs to, using its last
 * node_modules segment.
 */
export const parseNodeModuleFromPath = (resolved: string): Option.Option<string> => {
  const path = normalizePath(resolved);
  return Option.map(Str.lastIndexOf(NODE_MODULES_PART)(path), (index) =>
    Str.slice(START, packageDirectoryEnd(path, index))(path),
  );
};

/** Tells whether a path lies inside an installed dependency. */
export const pathContainsNodeModules = (path: string): boolean =>
  Str.includes(NODE_MODULES_PART)(path);
