import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { readRawPackageJson } from "@r_masseater/pnpm-files/npm";
import { baseName, isInside, parent } from "@r_masseater/quinvaro";
import { checksFailed, givenFiles, listGitFiles } from "@r_masseater/vpa";
import type { mergeOutcomes, defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, HashSet, Path, Predicate, Result, pipe } from "effect";

import type { Settings } from "#/settings.ts";

import { findingsOf } from "./attw-findings.ts";
import { checkedTarball, onDisk, packedDirectoryOf, tarballOf } from "./packed-package.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type Findings = Outcome["findings"];

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-attw.attw-check.concurrency */
const CONCURRENCY = 8;

type Read = Result.Result<
  Effect.Success<ReturnType<typeof readRawPackageJson>>,
  Effect.Error<ReturnType<typeof readRawPackageJson>>
>;

/** @hime5 vpa-attw.attw-check.package */
interface Package {
  readonly manifest: string;
  readonly read: Read;
}

const isManifest = (file: string): boolean => baseName(file) === PACKAGE_JSON_FILE;

const directoryOf = (path: Path.Path, root: string, manifest: string): string =>
  path.dirname(path.join(root, manifest));

const packageAt =
  (root: string) =>
  (manifest: string): Effect.Effect<Package, never, Path.Path> =>
    Effect.gen(function* packageIn() {
      const path = yield* Path.Path;
      const read = yield* readRawPackageJson(directoryOf(path, root, manifest)).pipe(Effect.result);
      return { manifest, read };
    });

const isPublished = ({
  name,
  version,
  private: isPrivate,
}: Readonly<Record<string, unknown>>): boolean =>
  isPrivate !== true && Predicate.isString(name) && Predicate.isString(version);

const isChecked = ({ read }: Package): boolean =>
  Result.match(read, { onFailure: () => true, onSuccess: isPublished });

const holdsOneOf = (packages: readonly Package[]): ((holder: Package) => boolean) => {
  const directories = pipe(
    packages,
    Arr.map(({ manifest }) => parent(manifest)),
  );
  return ({ manifest }) => {
    const isHeld = isInside(parent(manifest));
    return pipe(directories, Arr.some(isHeld));
  };
};

const turnsOf = (packages: readonly Package[]): readonly (readonly Package[])[] => {
  const isHolder = holdsOneOf(packages);
  const holders = pipe(packages, Arr.filter(isHolder));
  const others = pipe(packages, Arr.filter(Predicate.not(isHolder)));
  return [others, ...pipe(holders, Arr.map(Arr.of))];
};

const findingsIn =
  (root: string, settings: Settings) =>
  ({ manifest, read }: Package): Effect.Effect<Findings, ToolError, ToolServices> =>
    Effect.gen(function* inspect() {
      if (Result.isFailure(read)) {
        const { reason } = read.failure;
        return [{ rule: "attw/unreadable-manifest", file: manifest, message: reason }];
      }
      const path = yield* Path.Path;
      const checked = yield* tarballOf(directoryOf(path, root, manifest)).pipe(
        Effect.flatMap(checkedTarball),
        Effect.mapError(({ message }) =>
          checksFailed(`${manifest} のパッケージを検査できない`, [message]),
        ),
      );
      return yield* Effect.forEach(
        findingsOf(checked, settings),
        onDisk({
          root,
          manifest,
          directory: packedDirectoryOf(read.success),
          textOf: checked.textOf,
        }),
        { concurrency: 1 },
      );
    });

const askedAmong = (
  context: ToolContext,
  listed: readonly string[],
  packages: readonly Package[],
): Effect.Effect<readonly Package[], ToolError, ToolServices> => {
  const manifests = HashSet.fromIterable(
    pipe(
      packages,
      Arr.map(({ manifest }) => manifest),
    ),
  );
  const isTarget = (file: string): boolean => HashSet.has(manifests, file);
  return givenFiles({ context, listed, isTarget }).pipe(
    Effect.map((files) => {
      const asked = HashSet.fromIterable(files);
      return pipe(
        packages,
        Arr.filter(({ manifest }) => HashSet.has(asked, manifest)),
      );
    }),
  );
};

/** @internal */
export const attwCheck = (context: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const { root, settings } = context;
    const listed = yield* listGitFiles(root, []);
    const manifests = pipe(listed, Arr.filter(isManifest));
    const read = yield* Effect.forEach(manifests, packageAt(root), { concurrency: CONCURRENCY });
    const packages = pipe(read, Arr.filter(isChecked));
    const asked = yield* askedAmong(context, listed, packages);
    const found = yield* Effect.forEach(
      turnsOf(asked),
      Effect.forEach(findingsIn(root, settings), { concurrency: CONCURRENCY }),
      { concurrency: 1 },
    );
    return { packages: asked.length, findings: pipe(found, Arr.flatten, Arr.flatten) };
  });
