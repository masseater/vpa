import { readRawPackageJson } from "@r_masseater/kestrion/npm";
import { isInside, parent } from "@r_masseater/quinvaro";
import { checksFailed, listGitFiles } from "@r_masseater/vpa";
import type { mergeOutcomes, defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, HashSet, Option, Path, Predicate, flow, pipe } from "effect";

import { findingsOf } from "./attw-findings.ts";
import { checkedTarball, onDisk, packedDirectoryOf, tarballOf } from "./packed-package.ts";
import type { Settings } from "./settings.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type Findings = Outcome["findings"];

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-attw.attw-check.manifest-glob */
const MANIFESTS = ":(glob)**/package.json";

/** @hime5 vpa-attw.attw-check.concurrency */
const CONCURRENCY = 8;

const isPublished = ({
  name,
  version,
  private: isPrivate,
}: Readonly<Record<string, unknown>>): boolean =>
  isPrivate !== true && Predicate.isString(name) && Predicate.isString(version);

const manifestsIn = (
  root: string,
  pathspecs: readonly string[],
): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  Arr.match(pathspecs, {
    onEmpty: () => listGitFiles(root, [MANIFESTS]),
    onNonEmpty: (given) =>
      Effect.zipWith(
        listGitFiles(root, [MANIFESTS]),
        listGitFiles(root, given),
        (manifests, files) => {
          const selected = HashSet.fromIterable(files);
          return pipe(
            manifests,
            Arr.filter((manifest) => HashSet.has(selected, manifest)),
          );
        },
        { concurrent: true },
      ),
  });

const holdsOneOf = (manifests: readonly string[]): ((manifest: string) => boolean) => {
  const directories = pipe(manifests, Arr.map(parent));
  return (manifest) => {
    const isHeld = isInside(parent(manifest));
    return pipe(directories, Arr.some(isHeld));
  };
};

const turnsOf = (manifests: readonly string[]): readonly (readonly string[])[] => {
  const holders = pipe(manifests, Arr.filter(holdsOneOf(manifests)));
  const others = pipe(manifests, Arr.difference(holders));
  return [others, ...pipe(holders, Arr.map(Arr.of))];
};

const findingsAt =
  (root: string, settings: Settings) =>
  (manifest: string): Effect.Effect<Option.Option<Findings>, ToolError, ToolServices> =>
    Effect.gen(function* inspect() {
      const path = yield* Path.Path;
      const directory = path.dirname(path.join(root, manifest));
      const read = yield* readRawPackageJson(directory).pipe(Effect.result);
      if (Predicate.isTagged(read, "Failure")) {
        const { reason } = read.failure;
        return Option.some([{ rule: "attw/unreadable-manifest", file: manifest, message: reason }]);
      }
      if (!isPublished(read.success)) {
        return Option.none();
      }
      const checked = yield* tarballOf(directory).pipe(
        Effect.flatMap(checkedTarball),
        Effect.mapError(({ message }) =>
          checksFailed(`vpa-attw: ${manifest} のパッケージを検査できない\n  ${message}`),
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
      ).pipe(Effect.asSome);
    });

/** @internal */
export const attwCheck = ({
  root,
  settings,
  arguments: pathspecs,
}: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const manifests = yield* manifestsIn(root, pathspecs);
    const inspected = yield* Effect.forEach(
      turnsOf(manifests),
      Effect.forEach(findingsAt(root, settings), { concurrency: CONCURRENCY }),
      { concurrency: 1 },
    ).pipe(Effect.map(flow(Arr.flatten, Arr.getSomes)));
    return { files: inspected.length, findings: Arr.flatten(inspected) };
  });
