import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Context,
  Effect,
  Layer,
  Option,
  Path,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { constantFrom, record } from "fast-check";

import { wayTo } from "./way.ts";

/** @hime5 vpa-lintframe.test.way.tree */
type Tree = Readonly<Record<string, string>>;

/** @hime5 vpa-lintframe.test.way.nodes */
type Nodes = ReadonlyMap<string, string>;

/** @hime5 vpa-lintframe.test.way.plan */
interface Plan {
  readonly asked: string;
  readonly tree: Tree;
}

/** @hime5 vpa-lintframe.test.way.walk */
interface Walk {
  readonly at: string;
  readonly steps: readonly string[];
  readonly left: number;
}

/** @hime5 vpa-lintframe.test.way.entered */
interface Entered {
  readonly seen: string;
  readonly next: Option.Option<Walk>;
}

/** @hime5 vpa-lintframe.test.way.expected */
interface Expected {
  readonly needed: readonly string[];
  readonly spare: readonly string[];
}

/** @hime5 vpa-lintframe.test.way.runs */
const RUNS = 300;

/** @hime5 vpa-lintframe.test.way.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.way.most-links */
const MOST_LINKS = 40;

/** @hime5 vpa-lintframe.test.way.one-link */
const ONE_LINK = 1;

/** @hime5 vpa-lintframe.test.way.law */
const LAW = "the way holds each place whose change can change what is found at its end";

/** @hime5 vpa-lintframe.test.way.way */
const WAY = "way";

/** @hime5 vpa-lintframe.test.way.top */
const TOP = "/";

/** @hime5 vpa-lintframe.test.way.root */
const ROOT = "/in";

/** @hime5 vpa-lintframe.test.way.outside */
const OUTSIDE = "/out";

/** @hime5 vpa-lintframe.test.way.above */
const ABOVE = "..";

/** @hime5 vpa-lintframe.test.way.absent */
const ABSENT = "absent";

/** @hime5 vpa-lintframe.test.way.file */
const FILE = "a file";

/** @hime5 vpa-lintframe.test.way.folder */
const FOLDER = "a folder";

/** @hime5 vpa-lintframe.test.way.nothing */
const NOTHING = "nothing";

/** @hime5 vpa-lintframe.test.way.below-a-file */
const BELOW_A_FILE = "a path below a file";

/** @hime5 vpa-lintframe.test.way.loop */
const LOOP = "links that lead to each other";

/** @hime5 vpa-lintframe.test.way.link */
const LINK = "a link at the end";

/** @hime5 vpa-lintframe.test.way.folder-link */
const FOLDER_LINK = "a link to a folder on the way";

/** @hime5 vpa-lintframe.test.way.step-up */
const STEP_UP = "a step up on the way";

/** @hime5 vpa-lintframe.test.way.step-to-the-top */
const STEP_TO_THE_TOP = "a step up to the top";

/** @hime5 vpa-lintframe.test.way.leaves-the-root */
const LEAVES_THE_ROOT = "a place outside the root";

/** @hime5 vpa-lintframe.test.way.states */
const STATES = [
  LINK,
  FOLDER_LINK,
  STEP_UP,
  STEP_TO_THE_TOP,
  LEAVES_THE_ROOT,
  NOTHING,
  BELOW_A_FILE,
  LOOP,
];

/** @hime5 vpa-lintframe.test.way.names */
const NAMES = ["a", "b", "d"];

/** @hime5 vpa-lintframe.test.way.places */
const PLACES = ["/in/a", "/in/b", "/in/d", "/in/d/a", "/in/d/b", "/out/a", "/out/d", "/out/d/a"];

/** @hime5 vpa-lintframe.test.way.asked */
const ASKED = [ROOT, ...PLACES, "/in/a/b", "/in/d/a/b", "/in/b/a"];

/** @hime5 vpa-lintframe.test.way.targets */
const TARGETS = [
  "a",
  "./b",
  "d",
  "d/a",
  "d/b/",
  "../a",
  "d/../b",
  "d/../../in/b",
  "../d/../b",
  "..",
  "../out/d",
  "../../out/a",
  "a/../b",
  "/in/b",
  "/in/d",
  "/in",
  "/out/a",
  "/out/d/../a",
  "gone/a",
];

/** @hime5 vpa-lintframe.test.way.node-arb */
const nodeArb = constantFrom(ABSENT, FILE, FILE, FOLDER, ...TARGETS);

/** @hime5 vpa-lintframe.test.way.tree-arb */
const treeArb = pipe(
  PLACES,
  Arr.map((place) => [place, nodeArb] as const),
  Rec.fromEntries,
  (nodes) => record(nodes),
);

/** @hime5 vpa-lintframe.test.way.plan-arb */
const planArb = record({ asked: constantFrom(...ASKED), tree: treeArb });

const stepsIn = (text: string): readonly string[] =>
  pipe(
    Str.split(text, "/"),
    Arr.filter((step) => step !== "" && step !== "."),
  );

const placeOf = (steps: readonly string[]): string => `/${Arr.join(steps, "/")}`;

const folderOf = (place: string): string => pipe(stepsIn(place), Arr.dropRight(ONE_LINK), placeOf);

const within = (folder: string, name: string): string => placeOf([...stepsIn(folder), name]);

const isBelow =
  (place: string) =>
  (other: string): boolean =>
    Str.startsWith(`${place}/`)(other);

const isWritten = (tree: Tree, place: string): boolean => {
  const nodeAt = (at: string): string => tree[at] ?? ABSENT;
  return nodeAt(place) !== ABSENT && Arr.contains([ABSENT, FOLDER], nodeAt(folderOf(place)));
};

const nodesOf = (tree: Tree): Nodes => {
  const written = pipe(
    Rec.toEntries(tree),
    Arr.filter(([place]) => isWritten(tree, place)),
  );
  const above = pipe(
    written,
    Arr.map(([place]) => folderOf(place)),
  );
  const folders = pipe(
    [TOP, ROOT, OUTSIDE, ...above],
    Arr.map((place) => [place, FOLDER] as const),
  );
  return new Map([...folders, ...written]);
};

const namesIn = (nodes: Nodes, folder: string): string =>
  pipe(
    Arr.fromIterable(nodes.keys()),
    Arr.filter((place) => place !== folder && folderOf(place) === folder),
    Arr.sortBy(Str.Order),
    Arr.join(" "),
  );

const along = ({ at, steps, left }: Walk, target: string): Entered => {
  if (left < ONE_LINK) {
    return { seen: LOOP, next: Option.none() };
  }
  const from = pipe(
    Option.liftPredicate(TOP, (top) => Str.startsWith(top)(target)),
    Option.getOrElse(() => at),
  );
  const next = { at: from, steps: [...stepsIn(target), ...steps], left: left - ONE_LINK };
  const seen = Arr.match(steps, { onEmpty: () => LINK, onNonEmpty: () => FOLDER_LINK });
  return { seen, next: Option.some(next) };
};

const steppedTo = (above: string): string => {
  if (above === TOP) {
    return STEP_TO_THE_TOP;
  }
  return STEP_UP;
};

const entered = (nodes: Nodes, { at, steps, left }: Walk, step: string): Entered => {
  if (step === ABOVE) {
    const above = folderOf(at);
    return { seen: steppedTo(above), next: Option.some({ at: above, steps, left }) };
  }
  const place = within(at, step);
  const node = nodes.get(place) ?? NOTHING;
  if (Arr.contains([FILE, FOLDER], node)) {
    return { seen: node, next: Option.some({ at: place, steps, left }) };
  }
  if (node === NOTHING) {
    return { seen: NOTHING, next: Option.none() };
  }
  return along({ at, steps, left }, node);
};

const passedIn =
  (nodes: Nodes) =>
  (walk: Walk): readonly string[] =>
    Arr.match(walk.steps, {
      onEmpty: () => {
        const node = nodes.get(walk.at) ?? NOTHING;
        return [`${node} at ${walk.at} with ${namesIn(nodes, walk.at)}`];
      },
      onNonEmpty: ([step, ...steps]) => {
        if (nodes.get(walk.at) !== FOLDER) {
          return [BELOW_A_FILE];
        }
        const { seen, next } = entered(nodes, { ...walk, steps }, step);
        return [seen, ...pipe(Option.toArray(next), Arr.flatMap(passedIn(nodes)))];
      },
    });

const passedTo = (nodes: Nodes, asked: string): readonly string[] =>
  passedIn(nodes)({ at: TOP, steps: stepsIn(asked), left: MOST_LINKS });

const endOf = (nodes: Nodes, asked: string): string =>
  pipe(
    passedTo(nodes, asked),
    Arr.last,
    Option.getOrElse(() => NOTHING),
  );

const without = (nodes: Nodes, place: string): Nodes =>
  new Map(
    pipe(
      Arr.fromIterable(nodes),
      Arr.filter(([other]) => other !== place && !isBelow(place)(other)),
    ),
  );

const changesAt = (nodes: Nodes, place: string): readonly Nodes[] => {
  const removed = without(nodes, place);
  return [removed, new Map([...removed, [place, FILE]])];
};

const entriesIn = (folder: string): readonly string[] => {
  if (folder === TOP) {
    return [OUTSIDE];
  }
  return pipe(
    NAMES,
    Arr.map((name) => within(folder, name)),
  );
};

const upFrom = (place: string): readonly string[] => {
  if (place === ROOT || place === TOP) {
    return [place];
  }
  return [place, ...upFrom(folderOf(place))];
};

const isRead =
  (end: string) =>
  (place: string): boolean =>
    Str.startsWith(`${FILE} at ${place} `)(end);

const neededIn = ({ asked, tree }: Plan): readonly string[] => {
  const nodes = nodesOf(tree);
  const end = endOf(nodes, asked);
  const matters = (place: string): boolean =>
    pipe(
      changesAt(nodes, place),
      Arr.some((changed) => endOf(changed, asked) !== end),
    );
  const isNeeded = ([place, node]: readonly [string, string]): boolean =>
    isRead(end)(place) || (node === FOLDER && pipe(entriesIn(place), Arr.some(matters)));
  const steppedOnto = pipe(
    passedTo(nodes, asked),
    Arr.filter((state) => state === STEP_TO_THE_TOP),
    Arr.map(() => TOP),
  );
  return pipe(
    Arr.fromIterable(nodes),
    Arr.filter(isNeeded),
    Arr.flatMap(([place]) => upFrom(place)),
    Arr.appendAll(steppedOnto),
    Arr.dedupe,
    Arr.sortBy(Str.Order),
  );
};

const isFound = (end: string): boolean =>
  pipe(
    [FILE, FOLDER],
    Arr.some((kind) => Str.startsWith(kind)(end)),
  );

const expectedOf = (plan: Plan): Expected => {
  const nodes = nodesOf(plan.tree);
  const needed = neededIn(plan);
  const spare = pipe(
    Arr.fromIterable(nodes.keys()),
    Arr.filter((place) => isFound(endOf(nodes, plan.asked)) && !Arr.contains(needed, place)),
    Arr.filter((place) => place !== ROOT),
  );
  return { needed, spare };
};

const reached = ({ asked, tree }: Plan): readonly string[] => {
  const leaves = pipe(
    neededIn({ asked, tree }),
    Arr.filter(isBelow(OUTSIDE)),
    Arr.map(() => LEAVES_THE_ROOT),
  );
  return pipe(
    [...passedTo(nodesOf(tree), asked), ...leaves],
    Arr.filter((state) => Arr.contains(STATES, state)),
    Arr.dedupe,
  );
};

const texts = (observations: readonly Observation[]): readonly string[] =>
  pipe(
    observations,
    Arr.flatMap(({ value }) => Arr.ensure(value)),
    Arr.filter(Predicate.isString),
  );

const linksIn = (tree: Tree): Nodes => {
  const links = pipe(
    Arr.fromIterable(nodesOf(tree)),
    Arr.filter(([, node]) => node !== FILE && node !== FOLDER),
  );
  return new Map(links);
};

const treeOf = (written: Tree): Tree => ({
  ...pipe(
    PLACES,
    Arr.map((place) => [place, ABSENT] as const),
    Rec.fromEntries,
  ),
  ...written,
});

const constructed = (
  state: string,
  asked: string,
  written: Tree,
): { name: string; enters: string[]; build: () => Plan } => ({
  name: state,
  enters: [state],
  build: () => ({ asked, tree: treeOf(written) }),
});

oracleProperty({
  id: "vpa-lintframe.way",
  owns: ["src/check-files/remember/watch-files/way.ts#wayTo"],
  law: {
    statement:
      "The way of a path holds the file that the path leads to, each folder in which adding, removing or replacing one entry changes what the path leads to or which names lie there, and all folders above these, up to the root of the repository or, outside of it, up to the top. When the path leads to something, no other place that exists is on the way.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Cache",
    limits:
      "Eight places in two trees of two levels, inside and outside the root, each of them a file, a folder, absent or one of nineteen links. The root itself is not replaced: the folder above it is owed when a step up leads there.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: STATES,
    constructed: [
      constructed(LINK, "/in/a", { "/in/a": "d/a", "/in/d/a": FILE }),
      constructed(FOLDER_LINK, "/in/d/a", { "/in/d": "../out/d", "/out/d/a": FILE }),
      constructed(STEP_UP, "/in/a", {
        "/in/a": "d/../../in/b",
        "/in/d": "../out/d",
        "/out/d/a": FILE,
        "/in/b": FILE,
      }),
      constructed(STEP_TO_THE_TOP, "/in/a", {
        "/in/a": "d/../../in/b",
        "/in/d": "/in",
        "/in/b": FILE,
      }),
      constructed(LEAVES_THE_ROOT, "/in/a", { "/in/a": "/out/a", "/out/a": FILE }),
      constructed(NOTHING, "/in/d/a", { "/in/d/b": FILE }),
      constructed(BELOW_A_FILE, "/in/a/b", { "/in/a": FILE }),
      constructed(LOOP, "/in/a", { "/in/a": "./b", "/in/b": "a" }),
    ],
  },
  reached,
  model: expectedOf,
  driver: ({ asked, tree }, observe) =>
    Effect.gen(function* walking() {
      const services = yield* Layer.build(Path.layer);
      const path = Context.get(services, Path.Path);
      return wayTo({ path, root: ROOT, links: linksIn(tree) })(asked);
    }).pipe(
      Effect.scoped,
      Effect.catchCause((cause) => Effect.succeed([String(cause)])),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(WAY, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, { needed, spare }) => {
    const way = texts(observations);
    const missing = Arr.difference(needed, way);
    const extra = Arr.intersection(spare, way);
    return differs(WAY, LAW, { missing, extra }, { missing: [], extra: [] }) ?? pass;
  },
  calibrations: [
    {
      name: "knows the end only",
      law: LAW,
      history: { constructed: LINK },
      corrupt: (): readonly Observation[] => [{ checkpoint: WAY, value: ["/in/a", ROOT] }],
    },
  ],
});
