import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Effect, Layer, Array as Arr, pipe } from "effect";

import { expected, inputs } from "./differential-data.test.support.ts";
import type {
  ExpectedPackageNameData,
  ExpectedPathData,
} from "./differential-data.test.support.ts";
import {
  getTypesPackageName,
  mangleScopedPackageName,
  unmangleScopedPackageName,
} from "./package-names.ts";
import { getRootLength } from "./path-roots.ts";
import {
  combinePaths,
  getDirectoryPath,
  getNormalizedAbsolutePath,
  getPathComponents,
  normalizePath,
} from "./paths.ts";

/**
 * Checks that every port of the TypeScript path helpers gives the same root length, normalization,
 * absolute, directory, joined and component results that TypeScript 5.6 recorded for one path.
 */
const matchesPath = (entry: ExpectedPathData): Effect.Effect<void> =>
  Effect.sync(() => {
    deepStrictEqual(
      {
        path: entry.path,
        rootLength: getRootLength(entry.path),
        normalized: normalizePath(entry.path),
        absolute: getNormalizedAbsolutePath(entry.path, "/base/dir"),
        directory: getDirectoryPath(entry.path),
        combined: combinePaths("/base", entry.path),
        components: getPathComponents(entry.path),
      },
      entry,
    );
  });

/**
 * Checks that mangling, unmangling and the @types name of one package name agree with what
 * TypeScript 5.6 recorded.
 */
const matchesPackageName = (entry: ExpectedPackageNameData): Effect.Effect<void> =>
  Effect.sync(() => {
    deepStrictEqual(
      {
        name: entry.name,
        mangled: mangleScopedPackageName(entry.name),
        unmangled: unmangleScopedPackageName(entry.name),
        typesPackage: getTypesPackageName(entry.name),
      },
      entry,
    );
  });

/**
 * Checks that the recorded TypeScript results cover exactly the paths and package names of the
 * input fixtures, so no input goes untested.
 * @hime5 vite-plus-adopt.test.path-helpers.covers-every-input
 */
const coversEveryInput = Effect.sync(() => {
  deepStrictEqual(
    [
      pipe(
        expected.paths,
        Arr.map(({ path }) => path),
      ),
      pipe(
        expected.packageNames,
        Arr.map(({ name }) => name),
      ),
    ],
    [inputs.paths, inputs.packageNames],
  );
});

layer(Layer.empty)("path helpers match TypeScript 5.6", (it) => {
  for (const entry of expected.paths) {
    it.effect(entry.path, () => matchesPath(entry));
  }
});

layer(Layer.empty)("package name mangling matches TypeScript 5.6", (it) => {
  for (const entry of expected.packageNames) {
    it.effect(entry.name, () => matchesPackageName(entry));
  }

  it.effect("covers every path and name in the fixtures", () => coversEveryInput);
});
