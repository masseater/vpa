import { DEPENDENCY_SECTIONS, PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { findWorkspaceProjects, readWorkspaceManifest } from "@r_masseater/node-repo/kestrion/pnpm";
import { toolFailed } from "@r_masseater/vpa";
import type { ToolError } from "@r_masseater/vpa";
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

/** @hime5 vpa-dependency-rules.list-dependencies.dependency */
export interface Dependency {
  readonly manifest: string;
  readonly field: (typeof DEPENDENCY_SECTIONS)[number];
  readonly name: string;
  readonly specifier: string;
}

/** @hime5 vpa-dependency-rules.list-dependencies.project */
interface Project {
  readonly rootDir: string;
  readonly manifest: Declared;
}

/** @hime5 vpa-dependency-rules.list-dependencies.declared */
type Declared = Readonly<Partial<Record<Dependency["field"], Readonly<Record<string, string>>>>>;

const manifestIn = (directory: string): string => {
  if (Str.isEmpty(directory)) {
    return PACKAGE_JSON_FILE;
  }
  return `${directory}/${PACKAGE_JSON_FILE}`;
};

const declaredIn =
  (manifest: string, declared: Declared) =>
  (field: Dependency["field"]): readonly Dependency[] =>
    pipe(
      Option.fromUndefinedOr(declared[field]),
      Option.getOrElse(() => ({})),
      Rec.toEntries,
      Arr.map(([name, specifier]): Dependency => ({ manifest, field, name, specifier })),
    );

const declaredBy =
  (root: string, path: Path.Path) =>
  ({ rootDir, manifest }: Project): readonly Dependency[] => {
    const file = manifestIn(path.relative(root, rootDir));
    return pipe(DEPENDENCY_SECTIONS, Arr.flatMap(declaredIn(file, manifest)));
  };

const byManifest = Order.mapInput(Str.Order, ({ manifest }: Dependency) => manifest);

/** @internal */
export const listDependencies = (
  root: string,
): Effect.Effect<readonly Dependency[], ToolError, Path.Path> =>
  Effect.gen(function* list() {
    const path = yield* Path.Path;
    const workspace = yield* readWorkspaceManifest(root);
    const patterns = pipe(
      workspace,
      Option.flatMap(({ packages }) => Option.fromNullishOr(packages)),
      Option.getOrElse((): readonly string[] => []),
    );
    const projects = yield* findWorkspaceProjects(root, patterns);
    return pipe(projects, Arr.flatMap(declaredBy(root, path)), Arr.sortBy(byManifest));
  }).pipe(Effect.mapError(toolFailed("dependencyRules")));
