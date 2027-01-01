import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { Path } from "effect";

/** @hime5 vpa-lintframe.way.most-links */
const MOST_LINKS = 40;

/** @hime5 vpa-lintframe.way.one-link */
const ONE_LINK = 1;

/** @hime5 vpa-lintframe.way.above */
const ABOVE = "..";

/**
 * @hime5 vpa-lintframe.way.ground
 * @internal
 */
export interface Ground {
  readonly path: Path.Path;
  readonly root: string;
  readonly links: ReadonlyMap<string, string>;
}

/** @hime5 vpa-lintframe.way.walk */
interface Walk {
  readonly at: string;
  readonly steps: readonly string[];
  readonly followed: number;
}

/** @hime5 vpa-lintframe.way.stepped */
interface Stepped extends Walk {
  readonly passed: readonly string[];
}

const stepsIn = ({ path }: Ground, text: string): readonly string[] =>
  pipe(Str.split(text, path.sep), Arr.flatMap(Str.split("/")));

const startFrom = (ground: Ground, at: string, target: string): Pick<Walk, "at" | "steps"> => {
  const { path } = ground;
  if (path.isAbsolute(target)) {
    const top = path.parse(target).root;
    return { at: top, steps: stepsIn(ground, Str.slice(top.length)(target)) };
  }
  return { at, steps: stepsIn(ground, target) };
};

const stepped = (ground: Ground, { at, followed }: Walk, step: string): Stepped => {
  const place = ground.path.join(at, step);
  if (step === ABOVE) {
    return { at: place, steps: [], followed, passed: [place] };
  }
  const target = ground.links.get(place);
  if (Predicate.isUndefined(target)) {
    return { at: place, steps: [], followed, passed: [] };
  }
  return { ...startFrom(ground, at, target), followed: followed + ONE_LINK, passed: [at] };
};

const passedOn =
  (ground: Ground) =>
  (walk: Walk): readonly string[] =>
    Arr.match(walk.steps, {
      onEmpty: () => [walk.at],
      onNonEmpty: ([step, ...rest]) => {
        const { at, steps, followed, passed } = stepped(ground, walk, step);
        if (followed > MOST_LINKS) {
          return passed;
        }
        return [...passed, ...passedOn(ground)({ at, steps: [...steps, ...rest], followed })];
      },
    });

const upFrom =
  ({ path, root }: Ground) =>
  (place: string): readonly string[] =>
    Arr.unfold(
      Option.some(place),
      Option.map((at) => [
        at,
        pipe(
          path.dirname(at),
          Option.liftPredicate((above) => at !== root && above !== at),
        ),
      ]),
    );

/** @internal */
export const wayTo =
  (ground: Ground) =>
  (place: string): readonly string[] =>
    pipe(
      passedOn(ground)({ ...startFrom(ground, ground.root, place), followed: 0 }),
      Arr.flatMap(upFrom(ground)),
      Arr.dedupe,
    );
