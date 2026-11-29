import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

export const TEMPLATE_REF = "9ecb0fb2417f850c05a91c5af4703b4f1380a028";

const TEMPLATE = "masseater/typescript-template/.github";

export const templateAction = (name: string): string => `${TEMPLATE}/actions/${name}`;

export const SETUP_ACTION = templateAction("setup");

export const VERIFY_ACTION = templateAction("verify");

export const MAINTAIN_WORKFLOW_FILE = "maintain-caches.yml";

export const MAINTAIN_WORKFLOW = `${TEMPLATE}/workflows/${MAINTAIN_WORKFLOW_FILE}`;

export const TEMPLATE_USE = new RegExp(String.raw`^${TEMPLATE}/(?:actions|workflows)/[^@]+@`, "u");

export const pinned = (path: string): string => `${path}@${TEMPLATE_REF}`;

export const CACHE_WORKFLOW = "cache.yml";

export const DEFAULT_BRANCH_ONLY =
  "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";

export const REGISTRY_ACCESS = `\${{ secrets.TAKUMI_GUARD_TOKEN }}`;

export const CACHE_WORKFLOW_SOURCE = Arr.join(
  [
    "name: cache",
    "",
    "on:",
    "  schedule:",
    '    - cron: "47 * * * *"',
    "  workflow_dispatch:",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  caches:",
    `    if: ${DEFAULT_BRANCH_ONLY}`,
    "    permissions:",
    "      actions: write",
    "      contents: read",
    `    uses: ${pinned(MAINTAIN_WORKFLOW)}`,
    "    secrets:",
    `      TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`,
    "",
  ],
  "\n",
);

const PINNED_USE = new RegExp(
  String.raw`(?<use>${TEMPLATE}/(?:actions|workflows)/[^@\s]+)@(?<ref>[0-9a-f]{40})`,
  "gu",
);

export const refsIn = (source: string): readonly string[] =>
  pipe(
    source,
    Str.matchAll(PINNED_USE),
    Arr.fromIterable,
    Arr.flatMap(({ groups }) =>
      pipe(Option.fromNullishOr(groups), Option.flatMap(Rec.get("ref")), Option.toArray),
    ),
  );

export const withoutRefs = (source: string): string =>
  pipe(source, Str.replaceAll(PINNED_USE, "$<use>"));
