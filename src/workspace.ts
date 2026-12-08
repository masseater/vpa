import { findWorkspaceProjectsNoCheck } from "@pnpm/workspace.projects-reader";
import { readWorkspaceManifest } from "@pnpm/workspace.workspace-manifest-reader";
import { DEPENDENCY_SECTIONS } from "@r_masseater/node-repo/kestrion";
import type { DependencySection } from "@r_masseater/node-repo/kestrion";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { attempt } from "./attempt.ts";
import type { VpToolsError } from "./errors.ts";

/**
 * File name of a workspace's npm manifest, joined onto each project directory to report where a
 * dependency is declared.
 * @hime5 vite-plus-adopt.workspace.manifest-file
 */
const MANIFEST_FILE = "package.json";

/**
 * Section of a manifest a dependency is declared in, such as dependencies or devDependencies.
 * @internal
 */
export type DependencyField = DependencySection;

/**
 * One package a workspace manifest declares, with the manifest, section and version range it
 * appears under.
 * @internal
 */
export interface Dependency {
  readonly manifest: string;
  readonly field: DependencyField;
  readonly name: string;
  readonly specifier: string;
}

/**
 * Dependency sections of a manifest as pnpm reads them, each mapping package names to version
 * ranges.
 */
type DeclaredDependencies = Readonly<
  Partial<Record<DependencyField, Readonly<Record<string, string>>>>
>;

/** Manifest path of one workspace project together with every package it declares. */
interface ListedManifest {
  readonly file: string;
  readonly dependencies: readonly Dependency[];
}

/** Runs a pnpm reader call and turns its failure into the tool's error. */
const pnpm = attempt("pnpm");

/** Sorts listed manifests by path so the dependency list comes out in a stable order. */
const byFile = Order.mapInput(Str.Order, ({ file }: ListedManifest) => file);

/**
 * Path of the manifest of a project, relative to the repository root, falling back to the root
 * manifest for the root project.
 */
const manifestIn = (directory: string): string =>
  pipe(
    Option.liftPredicate(directory, Str.isNonEmpty),
    Option.map((own) => `${own}/${MANIFEST_FILE}`),
    Option.getOrElse(() => MANIFEST_FILE),
  );

/**
 * Flattens every dependency section of one manifest into entries that remember the manifest and
 * section.
 */
const dependenciesIn = (file: string, declared: DeclaredDependencies): readonly Dependency[] =>
  pipe(
    DEPENDENCY_SECTIONS,
    Arr.flatMap((field) => {
      const entries = Option.fromUndefinedOr(declared[field]).pipe(
        Option.getOrElse(() => ({})),
        Rec.toEntries,
      );
      return pipe(
        entries,
        Arr.map(([name, specifier]): Dependency => ({ manifest: file, field, name, specifier })),
      );
    }),
  );

/**
 * Reads the pnpm workspace under a root and lists every dependency each project declares, ordered
 * by manifest path.
 * @internal
 */
export const listDependencies = (
  root: string,
): Effect.Effect<readonly Dependency[], VpToolsError, Path.Path> =>
  Effect.gen(function* list() {
    const path = yield* Path.Path;
    const workspace = yield* pnpm(() => readWorkspaceManifest(root));
    const patterns = pipe(
      Option.fromUndefinedOr(workspace),
      Option.flatMap(({ packages }) => Option.fromNullishOr(packages)),
      Option.getOrElse((): string[] => []),
    );
    const projects = yield* pnpm(() => findWorkspaceProjectsNoCheck(root, { patterns }));
    const listed = pipe(
      projects,
      Arr.map(({ rootDir, manifest }): ListedManifest => {
        const file = manifestIn(path.relative(root, rootDir));
        return { file, dependencies: dependenciesIn(file, manifest) };
      }),
    );
    return pipe(
      Arr.sort(listed, byFile),
      Arr.flatMap(({ dependencies }) => dependencies),
    );
  });
