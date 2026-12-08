import { layer } from "@effect/vitest";
import { deepStrictEqual, throws } from "@effect/vitest/utils";
import { Effect, Layer, Option, Record as Rec, Array as Arr, pipe } from "effect";
import { ModuleResolutionKind } from "tsrs/sync";

import { checkPackage } from "#attw-upstream/index.js";

import { createCompilerHostWrapperWith } from "./compiler-hosts.ts";
import {
  asJson,
  expected,
  fixtureNamed,
  inputs,
  packageOf,
} from "./differential-data.test.support.ts";
import type { ExpectedLookupData, FixtureData } from "./differential-data.test.support.ts";

/**
 * Checks that the package check gives the result recorded from upstream arethetypeswrong for one
 * fixture.
 */
const matchesCheckPackage = (fixture: FixtureData): Effect.Effect<void> =>
  Effect.gen(function* test() {
    const result = yield* Effect.promise(() => checkPackage(packageOf(fixture)));
    deepStrictEqual(Option.some(asJson(result)), Rec.get(expected.packages, fixture.name));
  });

/**
 * Checks that a module lookup through the compiler host resolves and traces as TypeScript 5.6
 * recorded.
 */
const matchesLookup = (lookup: ExpectedLookupData): Effect.Effect<void> =>
  Effect.sync(() => {
    const host = createCompilerHostWrapperWith(
      packageOf(fixtureNamed(lookup.fixture)),
      lookup.moduleResolution,
      "",
    );
    const { resolution, trace } = host.resolveModuleName(
      lookup.moduleName,
      lookup.containingFile,
      lookup.mode,
      lookup.noDtsResolution,
    );
    deepStrictEqual(
      {
        resolution: Option.fromNullishOr(resolution.resolvedModule).pipe(Option.map(asJson)),
        trace,
      },
      { resolution: Option.fromNullishOr(lookup.resolution), trace: lookup.trace },
    );
  });

/**
 * Checks that building a compiler host for classic module resolution fails, since TypeScript 5.6
 * hosts never use it.
 * @hime5 vite-plus-adopt.test.differential.rejects-classic-resolution
 */
const rejectsClassicResolution = Effect.sync(() => {
  throws(
    () => {
      createCompilerHostWrapperWith(
        packageOf(fixtureNamed("exports-patterns")),
        ModuleResolutionKind.Classic,
        "",
      );
    },
    new TypeError(`Unsupported module resolution kind: ${String(ModuleResolutionKind.Classic)}`),
  );
});

/**
 * Checks that the recorded lookups are exactly the lookups the fixtures ask for.
 * @hime5 vite-plus-adopt.test.differential.covers-every-lookup
 */
const coversEveryLookup = Effect.sync(() => {
  deepStrictEqual(
    pipe(
      expected.hostLookups,
      Arr.map(({ resolution: _resolution, trace: _trace, ...lookup }) => lookup),
    ),
    inputs.hostLookups,
  );
});

layer(Layer.empty)("checkPackage matches @arethetypeswrong/core 0.18.5 on TypeScript 5.6", (it) => {
  for (const fixture of inputs.fixtures) {
    it.effect(fixture.name, () => matchesCheckPackage(fixture));
  }
});

layer(Layer.empty)("module resolution through a compiler host matches TypeScript 5.6", (it) => {
  for (const [index, lookup] of expected.hostLookups.entries()) {
    it.effect(`lookup ${String(index)}: ${lookup.moduleName}`, () => matchesLookup(lookup));
  }

  it.effect("covers every lookup in the fixtures", () => coversEveryLookup);

  it.effect(
    "rejects a module resolution kind TypeScript 5.6 hosts never use",
    () => rejectsClassicResolution,
  );
});
