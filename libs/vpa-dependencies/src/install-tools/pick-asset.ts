import { endsWithAny, startsWithAny } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Order, Record as Rec, String as Str, pipe } from "effect";

/** @hime5 vpa-dependencies.pick-asset.supported-oses */
const OSES = ["linux", "darwin", "win32"] as const;

type Os = (typeof OSES)[number];

/** @hime5 vpa-dependencies.pick-asset.target */
interface Target {
  readonly os: Os;
  readonly arch: string;
}

/** @hime5 vpa-dependencies.pick-asset.patterns */
type Patterns = readonly (readonly [string, RegExp])[];

/** @hime5 vpa-dependencies.pick-asset.candidate */
interface Candidate {
  readonly asset: string;
  readonly toolRank: number;
  readonly namesArch: boolean;
  readonly isDebugBuild: boolean;
  readonly hasPreferredLibc: boolean;
  readonly formatRank: number;
}

/**
 * @hime5 vpa-dependencies.pick-asset.platforms
 * @internal
 */
export const PLATFORMS: readonly string[] = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
];

/** @hime5 vpa-dependencies.pick-asset.other-kind */
const OTHER = "other";

/** @hime5 vpa-dependencies.pick-asset.os-patterns */
const OS_PATTERNS: Patterns = [
  [
    "linux",
    /(?<![a-z\d])(?:linux(?:32|64)?|(?:many|musl)linux\d*|(?:ubuntu|debian|fedora|centos|rhel|alpine)\d*)(?![a-z\d])/iu,
  ],
  ["darwin", /(?<![a-z\d])(?:darwin|mac(?:osx?)?|osx|apple)\d*(?![a-z\d])/iu],
  ["win32", /(?<![a-z\d])(?:mingw(?:32|64)?|win(?:32|64|dows(?:32|64)?)?)(?![a-z\d])/iu],
  [
    OTHER,
    /(?<![a-z\d])(?:android|(?:free|net|open)bsd|dragonfly|illumos|solaris|aix|ios)(?![a-z\d])/iu,
  ],
];

/** @hime5 vpa-dependencies.pick-asset.arch-patterns */
const ARCH_PATTERNS: Patterns = [
  [
    "x64",
    /(?<![a-z\d])(?:x86[_-]?64|x64|amd64|em64t|intel(?:64)?)(?:[_-]?(?:v[1-4]|bit))?(?![a-z\d])/iu,
  ],
  ["arm64", /(?<![a-z\d])(?:(?:aarch|arm)[_-]?64(?:e|v8|[_-]?bit)?|armv8|silicon)(?![a-z\d])/iu],
  [
    OTHER,
    /(?<![a-z\d])(?:x86|i[3-7]86|386|ia32|ia64|x32|arm(?:32)?(?:v[5-7])?(?:hf|el|l)?|(?:thumb|riscv|loong|ppc|powerpc|s390|mips|sparc|wasm)[a-z\d]*)(?![a-z\d])/iu,
  ],
];

/** @hime5 vpa-dependencies.pick-asset.width-patterns */
const WIDTH_PATTERNS: Patterns = [
  [
    "x64",
    /(?<![a-z\d])(?:64[_-]?bit|(?:linux|win(?:dows)?|mac(?:os)?|osx|mingw)[_-]?64)(?![a-z\d])/iu,
  ],
  [
    OTHER,
    /(?<![a-z\d])(?:32[_-]?bit|(?:linux|windows)[_-]?32|(?:win|mac(?:os)?|osx)[_-]32)(?![a-z\d])/iu,
  ],
];

/** @hime5 vpa-dependencies.pick-asset.preferred-libc */
const PREFERRED_LIBC: Readonly<Record<string, RegExp>> = {
  linux: /(?<![a-z\d])(?:gnu|glibc|manylinux\d*)(?![a-z\d])/iu,
  win32: /(?<![a-z\d])msvc(?![a-z\d])/iu,
};

/** @hime5 vpa-dependencies.pick-asset.zip-formats */
const ZIPS: readonly string[] = [".zip"];

/** @hime5 vpa-dependencies.pick-asset.tar-formats */
const TARS: readonly (readonly string[])[] = [
  [".tar.gz", ".tgz"],
  [".tar.xz", ".txz", ".tar.bz2", ".tbz2", ".tbz"],
  [".tar.zst", ".tzst"],
];

/** @hime5 vpa-dependencies.pick-asset.formats */
const FORMATS: Readonly<Record<Os, readonly (readonly string[])[]>> = {
  linux: TARS,
  darwin: [...TARS, ZIPS],
  win32: [ZIPS, ...TARS],
};

/** @hime5 vpa-dependencies.pick-asset.debug-build */
const DEBUG_BUILD = /(?<![a-z\d])(?:debug|test)/iu;

const isOs = (value: string): value is Os => Arr.contains(OSES, value);

const targetOf = (platform: string): Option.Option<Target> => {
  const [os, arch = ""] = Str.split("-")(platform);
  return pipe(
    Option.liftPredicate(os, isOs),
    Option.map((known) => ({ os: known, arch })),
  );
};

const startsWithSeparator = startsWithAny([".", "_", "-"]);

const restAfter =
  (asset: string) =>
  (name: string): Option.Option<string> =>
    pipe(
      Option.liftPredicate(asset, (file) =>
        Str.startsWith(Str.toLowerCase(name))(Str.toLowerCase(file)),
      ),
      Option.map(Str.slice(name.length)),
      Option.filter(startsWithSeparator),
    );

const byLength = Order.mapInput(Order.Number, Str.length);

const platformPart = (asset: string, names: readonly string[]): string =>
  pipe(
    names,
    Arr.map(restAfter(asset)),
    Arr.getSomes,
    Arr.append(asset),
    Arr.sortBy(byLength),
    Arr.headNonEmpty,
  );

const kindsOf = (patterns: Patterns, part: string): readonly string[] =>
  pipe(
    patterns,
    Arr.filter(([, pattern]) => pattern.test(part)),
    Arr.map(([kind]) => kind),
  );

const archsOf = (part: string): readonly string[] =>
  pipe(
    [ARCH_PATTERNS, WIDTH_PATTERNS],
    Arr.map((patterns) => kindsOf(patterns, part)),
    Arr.findFirst(Arr.isReadonlyArrayNonEmpty),
    Option.getOrElse(() => []),
  );

const runsUnnamedArch = ({ os, arch }: Target): boolean => os !== "linux" || arch === "x64";

const isBuiltFor = (target: Target, part: string): boolean => {
  const oses = kindsOf(OS_PATTERNS, part);
  const archs = archsOf(part);
  return (
    Arr.contains(oses, target.os) &&
    !Arr.contains(oses, OTHER) &&
    (Arr.contains(archs, target.arch) ||
      (Arr.isReadonlyArrayEmpty(archs) && runsUnnamedArch(target)))
  );
};

const formatRankOf = (os: Os, asset: string): Option.Option<number> => {
  const lower = Str.toLowerCase(asset);
  return pipe(
    FORMATS[os],
    Arr.findFirstIndex((suffixes) => endsWithAny(suffixes)(lower)),
  );
};

const candidateOf =
  (target: Target, names: readonly string[]) =>
  (asset: string): Option.Option<Candidate> => {
    const part = platformPart(asset, names);
    return pipe(
      formatRankOf(target.os, asset),
      Option.filter(() => isBuiltFor(target, part)),
      Option.map((formatRank) => ({
        asset,
        toolRank: pipe(
          names,
          Arr.findFirstIndex((name) => Option.isSome(restAfter(asset)(name))),
          Option.getOrElse(() => names.length),
        ),
        namesArch: Arr.isReadonlyArrayNonEmpty(archsOf(part)),
        isDebugBuild: DEBUG_BUILD.test(part),
        hasPreferredLibc: pipe(
          Rec.get(PREFERRED_LIBC, target.os),
          Option.exists((libc) => libc.test(part)),
        ),
        formatRank,
      })),
    );
  };

const lowest = (rank: (candidate: Candidate) => number): Order.Order<Candidate> =>
  Order.mapInput(Order.Number, rank);

const without = (has: (candidate: Candidate) => boolean): Order.Order<Candidate> =>
  Order.mapInput(Order.Boolean, has);

const having = (has: (candidate: Candidate) => boolean): Order.Order<Candidate> =>
  Order.flip(without(has));

/** @hime5 vpa-dependencies.pick-asset.by-preference */
const byPreference = Order.combineAll<Candidate>([
  lowest(({ toolRank }) => toolRank),
  having(({ namesArch }) => namesArch),
  without(({ isDebugBuild }) => isDebugBuild),
  having(({ hasPreferredLibc }) => hasPreferredLibc),
  lowest(({ formatRank }) => formatRank),
  lowest(({ asset }) => asset.length),
  Order.mapInput(Order.String, ({ asset }) => asset),
]);

/** @internal */
export const pickAsset = (
  platform: string,
  names: readonly string[],
  assets: readonly string[],
): Option.Option<string> =>
  pipe(
    targetOf(platform),
    Option.map((target) => pipe(assets, Arr.map(candidateOf(target, names)), Arr.getSomes)),
    Option.map(Arr.sortBy(byPreference)),
    Option.flatMap(Arr.head),
    Option.map(({ asset }) => asset),
  );
