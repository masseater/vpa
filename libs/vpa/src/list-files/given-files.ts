import { afterPrefix, endsWithAny, includesAny, isInside, toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Path, String as Str, pipe } from "effect";

import type { ToolContext, ToolServices } from "#/define-tool/index.ts";
import { checksFailed } from "#/errors.ts";
import type { ToolError } from "#/errors.ts";

import { listGitEntries, listGitFiles } from "./git.ts";

/** @hime5 vpa.given-files.concurrency */
const CONCURRENCY = 8;

/** @hime5 vpa.given-files.alone */
const ALONE = 1;

/** @hime5 vpa.given-files.magic */
const MAGIC = ":";

/** @hime5 vpa.given-files.literal */
const LITERAL = ":(literal)";

/** @hime5 vpa.given-files.above */
const ABOVE = "..";

/** @hime5 vpa.given-files.wildcards */
const WILDCARDS = ["*", "?", "[", "\\"];

/** @hime5 vpa.given-files.folder-ends */
const FOLDER_ENDS = ["/", "/."];

/** @hime5 vpa.given-files.is-target */
type IsTarget = (file: string) => boolean;

/** @hime5 vpa.given-files.command */
type Command = Pick<ToolContext<unknown>, "arguments" | "key" | "root">;

/** @hime5 vpa.given-files.files */
type Files = Effect.Effect<readonly string[], ToolError, ToolServices>;

/**
 * @hime5 vpa.given-files.given-paths
 * @stability experimental
 */
export interface GivenPaths {
  readonly context: Command;
  readonly listed: readonly string[];
  readonly isTarget: IsTarget;
}

/** @hime5 vpa.given-files.lead */
interface Lead {
  readonly files: readonly string[];
  readonly isNamed: boolean;
  readonly refusal: Option.Option<string>;
}

/** @internal */
export const literally = (name: string): string => `${LITERAL}${name}`;

const nameIn = (path: Path.Path): ((given: string) => Option.Option<string>) => {
  const isWildcard = includesAny(
    pipe(
      WILDCARDS,
      Arr.filter((wildcard) => wildcard !== path.sep),
    ),
  );
  const isPlain = (given: string): boolean => !Str.startsWith(MAGIC)(given) && !isWildcard(given);
  return (given) =>
    pipe(
      afterPrefix(LITERAL)(given),
      Option.orElse(() => Option.liftPredicate(given, isPlain)),
      Option.filter((name) => Str.isNonEmpty(name) && !Str.startsWith(ABOVE)(path.normalize(name))),
    );
};

const filesNamed = (
  path: Path.Path,
  { context: { root }, listed }: GivenPaths,
): ((given: string) => readonly string[]) => {
  const files = new Set(listed);
  const filesAt = (name: string): readonly string[] => {
    const file = toPosix(path.relative(root, path.resolve(root, name)));
    if (files.has(file) && !endsWithAny(FOLDER_ENDS)(toPosix(name))) {
      return [file];
    }
    return pipe(listed, Arr.filter(isInside(file)));
  };
  const toName = nameIn(path);
  return (given) =>
    pipe(
      toName(given),
      Option.map(filesAt),
      Option.getOrElse(() => []),
    );
};

const filesGitFinds = ({
  context: { root },
  listed,
}: GivenPaths): ((pathspecs: readonly string[]) => Files) => {
  const files = new Set(listed);
  return (pathspecs) =>
    Effect.map(listGitEntries(root, pathspecs), (entries) =>
      pipe(
        entries,
        Arr.map(({ path }) => path),
        Arr.filter((file) => files.has(file)),
      ),
    );
};

const refusalOf =
  ({ context: { key }, isTarget }: GivenPaths) =>
  (given: string, files: readonly string[]): Option.Option<string> => {
    if (Arr.isReadonlyArrayEmpty(files)) {
      return Option.some(`${given} に当たるファイルが Git の一覧に無い`);
    }
    if (pipe(files, Arr.some(isTarget))) {
      return Option.none();
    }
    return Option.some(`${given} は ${key} の対象ではない`);
  };

const leadsOf = (request: GivenPaths): Effect.Effect<readonly Lead[], never, ToolServices> =>
  Effect.gen(function* leads() {
    const path = yield* Path.Path;
    const named = filesNamed(path, request);
    const found = filesGitFinds(request);
    const refusal = refusalOf(request);
    const askedOf = (given: string): Effect.Effect<Lead, never, ToolServices> =>
      Effect.match(found([given]), {
        onFailure: ({ message }) => ({ files: [], isNamed: false, refusal: Option.some(message) }),
        onSuccess: (files) => ({ files, isNamed: false, refusal: refusal(given, files) }),
      });
    return yield* Effect.forEach(
      request.context.arguments,
      (given) =>
        Arr.match(named(given), {
          onEmpty: () => askedOf(given),
          onNonEmpty: (files) =>
            Effect.succeed({ files, isNamed: true, refusal: refusal(given, files) }),
        }),
      { concurrency: CONCURRENCY },
    );
  });

const refuse = (leads: readonly Lead[]): Effect.Effect<void, ToolError> =>
  pipe(
    leads,
    Arr.map(({ refusal }) => refusal),
    Arr.getSomes,
    Arr.match({
      onEmpty: () => Effect.void,
      onNonEmpty: (refusals) =>
        Effect.fail(checksFailed("渡したパスに検査するファイルが無い", refusals)),
    }),
  );

const filesTogether = (request: GivenPaths, leads: readonly Lead[]): Files => {
  const isNamed = pipe(
    leads,
    Arr.every((lead) => lead.isNamed),
  );
  if (!isNamed && leads.length > ALONE) {
    return filesGitFinds(request)(request.context.arguments);
  }
  return Effect.succeed(
    pipe(
      leads,
      Arr.flatMap(({ files }) => files),
    ),
  );
};

/** @stability experimental */
export const givenFiles = (request: GivenPaths): Files =>
  Effect.gen(function* files() {
    if (Arr.isReadonlyArrayEmpty(request.context.arguments)) {
      return request.listed;
    }
    const leads = yield* leadsOf(request);
    yield* refuse(leads);
    const found = yield* filesTogether(request, leads);
    const given = new Set(found);
    return pipe(
      request.listed,
      Arr.filter((file) => given.has(file)),
    );
  });

/** @stability experimental */
export const listTargets = (context: Command, isTarget: IsTarget): Files =>
  listGitFiles(context.root, []).pipe(
    Effect.flatMap((listed) => givenFiles({ context, listed, isTarget })),
    Effect.map(Arr.filter(isTarget)),
  );
