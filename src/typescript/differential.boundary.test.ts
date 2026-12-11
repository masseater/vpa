import { layer } from "@effect/vitest";
import { deepStrictEqual, throws } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, Layer, Option, Record as Rec, Schema, pipe } from "effect";
import { ModuleResolutionKind } from "tsrs/sync";

import { Package, checkPackage } from "#attw-upstream/index.js";

import { createCompilerHostWrapperWith } from "./compiler-hosts.ts";
import expectedJson from "./differential.expected.json" with { type: "json" };
import fixturesJson from "./differential.fixtures.json" with { type: "json" };

/** @hime5 vite-plus-adopt.test.differential.fixture-schema */
const Fixture = Schema.Struct({
  name: Schema.String,
  packageName: Schema.String,
  packageVersion: Schema.String,
  resolvedUrl: Schema.String,
  typesPackage: Schema.optional(
    Schema.Struct({ packageName: Schema.String, packageVersion: Schema.String }),
  ),
  files: Schema.Record(Schema.String, Schema.String),
});

/** @hime5 vite-plus-adopt.test.differential.host-lookup-schema */
const HostLookup = Schema.Struct({
  fixture: Schema.String,
  moduleResolution: Schema.Finite,
  moduleName: Schema.String,
  containingFile: Schema.String,
  mode: Schema.Finite,
  noDtsResolution: Schema.Boolean,
});

/** @hime5 vite-plus-adopt.test.differential.fixtures-schema */
const Fixtures = Schema.Struct({
  fixtures: Schema.Array(Fixture),
  hostLookups: Schema.Array(HostLookup),
});

/** @hime5 vite-plus-adopt.test.differential.expected-lookup-schema */
const ExpectedLookup = Schema.Struct({
  ...HostLookup.fields,
  resolution: Schema.Unknown,
  trace: Schema.Array(Schema.String),
});

/** @hime5 vite-plus-adopt.test.differential.expected-schema */
const Expected = Schema.Struct({
  packages: Schema.Record(Schema.String, Schema.Unknown),
  hostLookups: Schema.Array(ExpectedLookup),
});

type FixtureData = typeof Fixture.Type;

type ExpectedLookupData = typeof ExpectedLookup.Type;

const undecodable = (): TypeError => new TypeError("The differential test data does not decode");

/** @hime5 vite-plus-adopt.test.differential.inputs */
const inputs = Schema.decodeOption(Fixtures)(fixturesJson).pipe(Option.getOrThrowWith(undecodable));

/** @hime5 vite-plus-adopt.test.differential.expected */
const expected = Schema.decodeOption(Expected)(expectedJson).pipe(
  Option.getOrThrowWith(undecodable),
);

const asJson = (value: object): unknown =>
  Option.getOrThrowWith(
    Schema.decodeOption(Schema.fromJsonString(Schema.Unknown))(toJson(value)),
    undecodable,
  );

const packageOf = (fixture: FixtureData): Package =>
  new Package(
    { ...fixture.files },
    fixture.packageName,
    fixture.packageVersion,
    fixture.resolvedUrl,
    fixture.typesPackage,
  );

const fixtureNamed = (name: string): FixtureData =>
  Arr.findFirst(inputs.fixtures, (fixture) => fixture.name === name).pipe(
    Option.getOrThrowWith(() => new TypeError(`No fixture named ${name}`)),
  );

const matchesCheckPackage = (fixture: FixtureData): Effect.Effect<void> =>
  Effect.gen(function* test() {
    const result = yield* Effect.promise(() => checkPackage(packageOf(fixture)));
    deepStrictEqual(Option.some(asJson(result)), Rec.get(expected.packages, fixture.name));
  });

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

/** @hime5 vite-plus-adopt.test.differential.rejects-classic-resolution */
const rejectsClassicResolutionAndCoversLookups = Effect.sync(() => {
  deepStrictEqual(
    pipe(
      expected.hostLookups,
      Arr.map(({ resolution: _resolution, trace: _trace, ...lookup }) => lookup),
    ),
    inputs.hostLookups,
  );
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

layer(Layer.empty)("checkPackage matches @arethetypeswrong/core 0.18.5 on TypeScript 5.6", (it) => {
  it.effect.each(inputs.fixtures)("$name", (fixture) => matchesCheckPackage(fixture));
});

layer(Layer.empty)("module resolution through a compiler host matches TypeScript 5.6", (it) => {
  it.effect.each(expected.hostLookups)("lookup $fixture: $moduleName", (lookup) =>
    matchesLookup(lookup),
  );

  it.effect(
    "covers every lookup in the fixtures and rejects classic resolution",
    () => rejectsClassicResolutionAndCoversLookups,
  );
});
