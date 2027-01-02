import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import {
  getTypesPackageName,
  mangleScopedPackageName,
  unmangleScopedPackageName,
} from "./package-json/index.ts";
import {
  combinePaths,
  getDirectoryPath,
  getNormalizedAbsolutePath,
  getPathComponents,
  normalizePath,
} from "./paths/index.ts";

/** @hime5 vpa-attw.test.path-helpers.runs */
const RUNS = 100;

/** @hime5 vpa-attw.test.path-helpers.authority */
const AUTHORITY = "TypeScript 5.6 path and package name semantics; masseater/masseater.dev#2281";

/** @hime5 vpa-attw.test.path-helpers.no-parts */
const NO_PARTS = 0;

/** @hime5 vpa-attw.test.path-helpers.path-start */
const PATH_START = 0;

/** @hime5 vpa-attw.test.path-helpers.fewest-parts */
const FEWEST_PARTS = 1;

/** @hime5 vpa-attw.test.path-helpers.regression-seed */
const REGRESSION_SEED = 1;

/** @hime5 vpa-attw.test.path-helpers.own-part */
const OWN_PART = 1;

/** @hime5 vpa-attw.test.path-helpers.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REGRESSION_SEED];

/** @hime5 vpa-attw.test.path-helpers.max-segments */
const MAX_SEGMENTS = 4;

/** @hime5 vpa-attw.test.path-helpers.segments */
const SEGMENTS: readonly string[] = ["src", "lib", "pkg", "index.ts", "foo-bar"];

/** @hime5 vpa-attw.test.path-helpers.scopes */
const SCOPES: readonly string[] = ["scope", "types", "r_masseater", "babel"];

/** @hime5 vpa-attw.test.path-helpers.names */
const NAMES: readonly string[] = ["core", "pkg", "utils", "node-repo"];

/** @hime5 vpa-attw.test.path-helpers.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 vpa-attw.test.path-helpers.path-plan */
interface PathPlan {
  readonly rootKind: "posix" | "dos" | "unc" | "file-url" | "relative";
  readonly parts: readonly string[];
  readonly useBackslash: boolean;
  readonly insertDotDot: boolean;
}

/** @hime5 vpa-attw.test.path-helpers.canonical-roots */
const CANONICAL_ROOTS: Readonly<Record<string, string>> = {
  posix: "/",
  dos: "C:/",
  unc: "//server/",
  "file-url": "file:///C:/",
  relative: "",
};

/** @hime5 vpa-attw.test.path-helpers.parts-arb */
const partsArb = array(constantFrom(...SEGMENTS), {
  minLength: FEWEST_PARTS,
  maxLength: MAX_SEGMENTS,
});

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

const packageNameOf = (scoped: boolean, scope: string, name: string): string => {
  if (scoped) {
    return `@${scope}/${name}`;
  }
  return name;
};

const mangledNameOf = (scoped: boolean, scope: string, name: string): string => {
  if (scoped) {
    return `${scope}__${name}`;
  }
  return name;
};

const rawRootOf = (rootKind: PathPlan["rootKind"], useBackslash: boolean): string => {
  if (rootKind === "dos" && useBackslash) {
    return "C:\\";
  }
  if (rootKind === "unc" && useBackslash) {
    return "\\\\server\\";
  }
  return CANONICAL_ROOTS[rootKind] ?? "";
};

const separatorOf = (rootKind: PathPlan["rootKind"], useBackslash: boolean): string => {
  if (useBackslash && rootKind !== "file-url") {
    return "\\";
  }
  return "/";
};

const buildRawPath = (plan: PathPlan): string => {
  const sep = separatorOf(plan.rootKind, plan.useBackslash);
  const rawRoot = rawRootOf(plan.rootKind, plan.useBackslash);
  const joined = Arr.join(plan.parts, sep);
  if (plan.insertDotDot) {
    return `${rawRoot}tmp${sep}..${sep}.${sep}${joined}`;
  }
  return `${rawRoot}${joined}`;
};

const expectedParentOf = (root: string, parts: readonly string[]): string => {
  const parentParts = parts.slice(PATH_START, parts.length - OWN_PART);
  if (parentParts.length === NO_PARTS) {
    return root;
  }
  return `${root}${Arr.join(parentParts, "/")}`;
};

const expectedUnderBase = (base: string, plan: PathPlan, canonical: string): string => {
  if (plan.rootKind === "relative") {
    return `${base}/${Arr.join(plan.parts, "/")}`;
  }
  return canonical;
};

const observePath = (
  input: string,
  observe: (checkpoint: string, value: unknown) => void,
): void => {
  const normalized = normalizePath(input);
  const [root = ""] = getPathComponents(input);
  observe("rootLength", root.length);
  observe("normalized", normalized);
  observe("idempotent", normalizePath(normalized));
  observe("directory", getDirectoryPath(normalized));
  observe("combined", combinePaths("/base", normalized));
  observe("absolute", getNormalizedAbsolutePath(normalized, "/base/dir"));
  observe("components", [...getPathComponents(normalized)]);
};

oracleProperty({
  id: "vpa-attw.typescript.package-names",
  owns: [
    "src/upstream-modules/typescript/package-json/package-names.ts#mangleScopedPackageName",
    "src/upstream-modules/typescript/package-json/package-names.ts#unmangleScopedPackageName",
    "src/upstream-modules/typescript/package-json/package-names.ts#getTypesPackageName",
  ],
  law: {
    statement:
      "mangleScopedPackageName maps @scope/name to scope__name and leaves unscoped names unchanged; unmangleScopedPackageName is its exact inverse on valid npm package names; getTypesPackageName prefixes @types/ to the mangled name.",
    authority: AUTHORITY,
    limits: "Evaluated on valid scoped (@scope/name) and unscoped npm package names without '__'.",
  },
  histories: {
    arbitrary: record({
      scoped: boolean(),
      scope: constantFrom(...SCOPES),
      name: constantFrom(...NAMES),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const raw = packageNameOf(plan.scoped, plan.scope, plan.name);
    const mangled = mangledNameOf(plan.scoped, plan.scope, plan.name);
    return {
      mangled,
      roundtrip: raw,
      typesPackage: `@types/${mangled}`,
    };
  },
  driver: (plan, observe) => {
    const raw = packageNameOf(plan.scoped, plan.scope, plan.name);
    const mangled = mangleScopedPackageName(raw);
    observe("mangled", mangled);
    observe("roundtrip", unmangleScopedPackageName(mangled));
    observe("typesPackage", getTypesPackageName(raw));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "mangled",
        law: "mangleScopedPackageName encodes @scope/name as scope__name",
        expected: expected.mangled,
      }),
      checkField({
        observations,
        checkpoint: "roundtrip",
        law: "unmangleScopedPackageName(mangleScopedPackageName(x)) === x",
        expected: expected.roundtrip,
      }),
      checkField({
        observations,
        checkpoint: "typesPackage",
        law: "getTypesPackageName returns @types/<mangled>",
        expected: expected.typesPackage,
      }),
    ]),
});

oracleProperty({
  id: "vpa-attw.typescript.path-roots-and-components",
  owns: [
    "src/upstream-modules/typescript/paths/path-roots.ts#getRootLength",
    "src/upstream-modules/typescript/paths/paths.ts#normalizePath",
    "src/upstream-modules/typescript/paths/paths.ts#getDirectoryPath",
    "src/upstream-modules/typescript/paths/paths.ts#combinePaths",
    "src/upstream-modules/typescript/paths/paths.ts#getNormalizedAbsolutePath",
    "src/upstream-modules/typescript/paths/paths.ts#getPathComponents",
  ],
  law: {
    statement:
      "getRootLength returns the exact root prefix length for POSIX, DOS drive, UNC, file URL, and relative paths; normalizePath converts backslashes, collapses '.' and parent '..' segments, and is idempotent; getDirectoryPath drops the final segment while fixing roots; combinePaths and getNormalizedAbsolutePath resolve relative paths under a base and replace the base when given a rooted path.",
    authority: AUTHORITY,
    limits:
      "Evaluated on constructed POSIX, DOS drive, UNC, file URL, and relative paths with simple ASCII segments.",
  },
  histories: {
    arbitrary: record({
      rootKind: constantFrom("posix", "dos", "unc", "file-url", "relative"),
      parts: partsArb,
      useBackslash: boolean(),
      insertDotDot: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const root = CANONICAL_ROOTS[plan.rootKind] ?? "";
    const canonical = `${root}${Arr.join(plan.parts, "/")}`;
    return {
      rootLength: root.length,
      normalized: canonical,
      idempotent: canonical,
      directory: expectedParentOf(root, plan.parts),
      combined: expectedUnderBase("/base", plan, canonical),
      absolute: expectedUnderBase("/base/dir", plan, canonical),
      components: [root, ...plan.parts],
    };
  },
  driver: (plan, observe) => {
    observePath(buildRawPath(plan), observe);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts(
      pipe(
        [
          ["rootLength", "getRootLength matches root prefix length", expected.rootLength],
          ["normalized", "normalizePath resolves slashes, '.', and '..'", expected.normalized],
          ["idempotent", "normalizePath is idempotent", expected.idempotent],
          ["directory", "getDirectoryPath strips final segment", expected.directory],
          ["combined", "combinePaths joins relative or replaces with rooted", expected.combined],
          ["absolute", "getNormalizedAbsolutePath resolves under /base/dir", expected.absolute],
          ["components", "getPathComponents splits root and segments", expected.components],
        ],
        Arr.map(([checkpoint, law, value]) =>
          checkField({
            observations,
            checkpoint: String(checkpoint),
            law: String(law),
            expected: value,
          }),
        ),
      ),
    ),
});
