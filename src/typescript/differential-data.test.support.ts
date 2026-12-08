import { toJson } from "@r_masseater/node-repo/text";
import { Array as Arr, Option, Schema } from "effect";

import { parseJson } from "#/json.ts";
import { Package } from "#attw-upstream/index.js";

import expectedJson from "./differential.expected.json" with { type: "json" };
import fixturesJson from "./differential.fixtures.json" with { type: "json" };

/**
 * Recorded npm package used as differential test input, with its files and optional types package.
 */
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

/**
 * Module resolution call recorded from upstream: the module, the importing file and the resolution
 * options.
 */
const HostLookup = Schema.Struct({
  fixture: Schema.String,
  moduleResolution: Schema.Finite,
  moduleName: Schema.String,
  containingFile: Schema.String,
  mode: Schema.Finite,
  noDtsResolution: Schema.Boolean,
});

/**
 * Whole input file of the differential tests: packages, paths, resolution calls and package names.
 */
const Fixtures = Schema.Struct({
  fixtures: Schema.Array(Fixture),
  paths: Schema.Array(Schema.String),
  hostLookups: Schema.Array(HostLookup),
  packageNames: Schema.Array(Schema.String),
});

/** Results upstream TypeScript gave for one path across its path helpers. */
const ExpectedPath = Schema.Struct({
  path: Schema.String,
  rootLength: Schema.Finite,
  normalized: Schema.String,
  absolute: Schema.String,
  directory: Schema.String,
  combined: Schema.String,
  components: Schema.Array(Schema.String),
});

/** A recorded resolution call with the resolution and trace upstream produced for it. */
const ExpectedLookup = Schema.Struct({
  ...HostLookup.fields,
  resolution: Schema.Unknown,
  trace: Schema.Array(Schema.String),
});

/** Mangled, unmangled and types package forms upstream gave for a package name. */
const ExpectedPackageName = Schema.Struct({
  name: Schema.String,
  mangled: Schema.String,
  unmangled: Schema.String,
  typesPackage: Schema.String,
});

/** Whole expected output file of the differential tests, recorded from upstream. */
const Expected = Schema.Struct({
  packages: Schema.Record(Schema.String, Schema.Unknown),
  paths: Schema.Array(ExpectedPath),
  hostLookups: Schema.Array(ExpectedLookup),
  packageNames: Schema.Array(ExpectedPackageName),
});

/** Decoded fixture package. */
export type FixtureData = typeof Fixture.Type;

/** Decoded expected resolution result. */
export type ExpectedLookupData = typeof ExpectedLookup.Type;

/** Decoded expected path helper results. */
export type ExpectedPathData = typeof ExpectedPath.Type;

/** Decoded expected package name forms. */
export type ExpectedPackageNameData = typeof ExpectedPackageName.Type;

/** Error raised when the recorded test data no longer matches its schema. */
const undecodable = (): TypeError => new TypeError("The differential test data does not decode");

/**
 * Decoded inputs shared by the differential tests against upstream.
 * @hime5 vite-plus-adopt.test.differential-data.inputs
 */
export const inputs = Schema.decodeOption(Fixtures)(fixturesJson).pipe(
  Option.getOrThrowWith(undecodable),
);

/**
 * Decoded upstream results the port must reproduce.
 * @hime5 vite-plus-adopt.test.differential-data.expected
 */
export const expected = Schema.decodeOption(Expected)(expectedJson).pipe(
  Option.getOrThrowWith(undecodable),
);

/** Round-trips a value through JSON so it compares like the recorded data. */
export const asJson = (value: object): unknown =>
  Option.getOrThrowWith(parseJson(toJson(value)), undecodable);

/** Builds an in-memory package for analysis from a recorded fixture. */
export const packageOf = (fixture: FixtureData): Package =>
  new Package(
    { ...fixture.files },
    fixture.packageName,
    fixture.packageVersion,
    fixture.resolvedUrl,
    fixture.typesPackage,
  );

/** Looks up a recorded fixture, failing the test when it is absent. */
export const fixtureNamed = (name: string): FixtureData =>
  Arr.findFirst(inputs.fixtures, (fixture) => fixture.name === name).pipe(
    Option.getOrThrowWith(() => new TypeError(`No fixture named ${name}`)),
  );
