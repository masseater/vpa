import { DEPENDENCY_SECTIONS, PACKAGE_JSON_FILE, PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { trimSlashes } from "@r_masseater/quinvaro";
import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { OpenFile, RuleContext } from "#/run-rules/index.ts";
import { contentOf, fieldIn, pairsIn, resolved, scalarIn } from "#/tree/index.ts";
import type { DataNode, DataTree } from "#/tree/index.ts";

export type Section = (typeof DEPENDENCY_SECTIONS)[number];

/** @hime5 vpa-treelint.declared.dependency */
export interface Dependency {
  readonly manifest: string;
  readonly section: Section;
  readonly name: string;
  readonly specifier: string;
  readonly node: DataNode;
}

const trimEndSlashes = trimSlashes({ leading: false, trailing: true });

/** @hime5 vpa-treelint.declared.excluding */
const EXCLUDING = "!";

/** @hime5 vpa-treelint.declared.current-directory */
const CURRENT_DIRECTORY = /^(?<excluding>!?)(?:\.\/)+/u;

const manifestPattern = (workspace: string): string =>
  pipe(`${workspace}/${PACKAGE_JSON_FILE}`, Str.replace(CURRENT_DIRECTORY, "$<excluding>"));

export const inWorkspaces = (globs: readonly string[]): ((manifest: string) => boolean) =>
  selects(pipe(globs, Arr.map(manifestPattern)));

const dependenciesIn =
  (manifest: string, content: DataNode) =>
  (section: Section): readonly Dependency[] =>
    pipe(
      fieldIn(section)(content),
      Option.match({ onNone: () => [], onSome: pairsIn }),
      Arr.flatMap(({ name, key, value }) =>
        pipe(
          scalarIn(value),
          Option.map((specifier) => ({ manifest, section, name, specifier, node: key })),
          Option.toArray,
        ),
      ),
    );

export const declaredIn = ({ filename, root }: OpenFile<DataTree>): readonly Dependency[] =>
  pipe(
    contentOf(root),
    Option.match({
      onNone: () => [],
      onSome: (content) =>
        pipe(DEPENDENCY_SECTIONS, Arr.flatMap(dependenciesIn(filename, content))),
    }),
  );

/** @hime5 vpa-treelint.declared.files */
type Files = Pick<RuleContext<DataTree, unknown>, "filesIn">;

const packagesIn = ({ root }: OpenFile<DataTree>): readonly string[] =>
  pipe(
    contentOf(root),
    Option.flatMap(fieldIn("packages")),
    Option.match({
      onNone: () => [],
      onSome: (packages) => pipe(resolved(packages).children, Arr.map(scalarIn), Arr.getSomes),
    }),
  );

const manifestGlobs = ({ filesIn }: Files): readonly string[] => [
  PACKAGE_JSON_FILE,
  ...pipe(
    filesIn([PNPM_WORKSPACE_FILE]),
    Arr.flatMap(packagesIn),
    Arr.map((glob) => pipe(glob, trimEndSlashes, manifestPattern)),
  ),
  `${EXCLUDING}**/node_modules/**`,
];

export const isWorkspaceManifest = (context: RuleContext<DataTree, unknown>): boolean =>
  pipe(context.filename, Str.endsWith(PACKAGE_JSON_FILE)) &&
  selects(manifestGlobs(context))(context.filename);

export const declaredEverywhere = (context: Files): readonly Dependency[] =>
  pipe(context.filesIn(manifestGlobs(context)), Arr.flatMap(declaredIn));
