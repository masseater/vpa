import {
  Array as Arr,
  Boolean as Bool,
  Number as Num,
  Option,
  Order,
  String as Str,
  pipe,
} from "effect";

/** @hime5 vite-plus-adopt.pick-asset.supported-oses Operating systems a tool install can target, in the spelling Node.js uses for process.platform. */
const OSES = ["linux", "darwin", "win32"] as const;

type Os = (typeof OSES)[number];

interface Target {
  readonly os: Os;
  readonly arch: string;
}

type Patterns = readonly (readonly [string, RegExp])[];

type Scored = readonly [number, string];

/** @hime5 vite-plus-adopt.pick-asset.platforms Platform strings for which tools are planned and downloaded, combining operating system and architecture. @internal */
export const PLATFORMS: readonly string[] = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
];

/** @hime5 vite-plus-adopt.pick-asset.os-match-score Points an asset earns when its name names the wanted operating system; required for any match. */
const OS_MATCH = 100;

/** @hime5 vite-plus-adopt.pick-asset.arch-match-score Points an asset earns when its name names the wanted CPU architecture. */
const ARCH_MATCH = 50;

/** @hime5 vite-plus-adopt.pick-asset.libc-match-score Points an asset earns when its C library build is the one preferred on the operating system, such as gnu on Linux. */
const LIBC_MATCH = 25;

/** @hime5 vite-plus-adopt.pick-asset.libc-other-penalty Penalty for an asset built against a C library other than the preferred one, such as musl on Linux. */
const LIBC_OTHER = -10;

/** @hime5 vite-plus-adopt.pick-asset.name-match-score Points an asset earns when its file name starts with one of the tool's names, so the tool's own binary wins over companions. */
const NAME_MATCH = 20;

/** @hime5 vite-plus-adopt.pick-asset.debug-build-penalty Penalty for an asset whose name marks it as a debug or test build. */
const DEBUG_BUILD = -20;

/** @hime5 vite-plus-adopt.pick-asset.zip-on-windows-score Archive score of a zip file on Windows, where zip is the usual release format and beats tarballs. */
const ZIP_ON_WINDOWS = 15;

/** @hime5 vite-plus-adopt.pick-asset.tar-zstd-score Archive score of a zstd-compressed tarball, the most preferred tarball compression. */
const TAR_ZSTD = 12;

/** @hime5 vite-plus-adopt.pick-asset.tar-xz-score Archive score of an xz-compressed tarball, preferred over gzip and bzip2. */
const TAR_XZ = 11;

/** @hime5 vite-plus-adopt.pick-asset.tar-score Archive score of a gzip or bzip2 tarball. */
const TAR = 10;

/** @hime5 vite-plus-adopt.pick-asset.zip-score Archive score of a zip file on macOS, ranked below every tarball. */
const ZIP = 5;

/** @hime5 vite-plus-adopt.pick-asset.no-score Neutral score that adds no points, used when a trait is absent and as the threshold an asset must exceed. */
const NOTHING = 0;

/** @hime5 vite-plus-adopt.pick-asset.os-patterns Recognizers for the operating system an asset name targets, including distribution and toolchain aliases and other systems that disqualify it. */
const OS_PATTERNS: Patterns = [
  [
    "linux",
    /(?:\b|_)(?:linux|manylinux[\d_]*|musllinux[\d_]*|ubuntu|debian|fedora|centos|rhel|alpine)(?:\b|_|32|64|-)/iu,
  ],
  ["darwin", /(?:\b|_)(?:darwin|mac(?:osx?)?|osx|apple)(?:\b|_)/iu],
  ["win32", /(?:\b|_)(?:mingw-w64|win(?:32|64|dows)?)(?:\b|_)/iu],
  ["other", /(?:\b|_)(?:android|freebsd|netbsd|openbsd|dragonfly|illumos|solaris|aix)(?:\b|_)/iu],
];

/** @hime5 vite-plus-adopt.pick-asset.arch-patterns Recognizers for the CPU architecture an asset name targets, with aliases such as amd64 and aarch64 and other architectures that disqualify it. */
const ARCH_PATTERNS: Patterns = [
  ["x64", /(?:\b|_)(?:x86[_-]64|x64|amd64)(?:\b|_)/iu],
  ["arm64", /(?:\b|_)(?:aarch_?64|arm_?64)(?:\b|_)/iu],
  [
    "other",
    /(?:\b|_)(?:x86|i[36]86|386|arm(?:v\d)?|riscv_?64(?:gc)?|loong(?:arch)?_?64|ppc64(?:le)?|s390x|mips(?:64)?(?:le)?)(?:\b|_)/iu,
  ],
];

/** @hime5 vite-plus-adopt.pick-asset.libc-patterns Recognizers for the C library or ABI an asset was built against: msvc, gnu or musl. */
const LIBC_PATTERNS: Patterns = [
  ["msvc", /(?:\b|_)msvc(?:\b|_)/iu],
  ["gnu", /(?:\b|_)(?:gnu(?:eabi(?:hf)?)?|glibc|manylinux[\d_]*)(?:\b|_)/iu],
  ["musl", /(?:\b|_)(?:musl(?:eabi(?:hf)?)?|musllinux[\d_]*)(?:\b|_)/iu],
];

/** @hime5 vite-plus-adopt.pick-asset.preferred-libc C library build favored on each operating system, or none on macOS where no variant exists. */
const PREFERRED_LIBC: Readonly<Record<Os, Option.Option<string>>> = {
  linux: Option.some("gnu"),
  darwin: Option.none(),
  win32: Option.some("msvc"),
};

/** @hime5 vite-plus-adopt.pick-asset.zip-scores Archive score of a zip file on each operating system; Linux accepts no zip asset. */
const ZIP_SCORES: Readonly<Record<Os, Option.Option<number>>> = {
  linux: Option.none(),
  darwin: Option.some(ZIP),
  win32: Option.some(ZIP_ON_WINDOWS),
};

/** @hime5 vite-plus-adopt.pick-asset.archive-formats Archive file extensions an installer can unpack, each with the score it gives on an operating system; other files are not candidates. */
const FORMATS: readonly (readonly [RegExp, (os: Os) => Option.Option<number>])[] = [
  [/\.zip$/iu, (os): Option.Option<number> => ZIP_SCORES[os]],
  [/\.(?:tar\.zst|tzst)$/iu, (): Option.Option<number> => Option.some(TAR_ZSTD)],
  [/\.(?:tar\.xz|txz)$/iu, (): Option.Option<number> => Option.some(TAR_XZ)],
  [/\.(?:tar\.gz|tgz|tar\.bz2|tbz2?)$/iu, (): Option.Option<number> => Option.some(TAR)],
];

/** @hime5 vite-plus-adopt.pick-asset.name-separator Character that must follow a tool name at the start of an asset name, so a longer name with the same prefix is not taken for it. */
const SEPARATOR = /^[._-]/u;

/** @hime5 vite-plus-adopt.pick-asset.debug-marker Words in an asset name that mark a debug or test build. */
const DEBUG = /debug|test/iu;

const isOs = (value: string): value is Os => Arr.contains(OSES, value);

const targetOf = (platform: string): Option.Option<Target> => {
  const [os, arch] = Str.split("-")(platform);
  return pipe(
    Option.fromNullishOr(os),
    Option.filter(isOs),
    Option.flatMap((known) =>
      Option.map(Option.fromNullishOr(arch), (cpu): Target => ({ os: known, arch: cpu })),
    ),
  );
};

const restAfter = (asset: string, name: string): Option.Option<string> =>
  pipe(
    Option.liftPredicate(asset, (file) =>
      Str.startsWith(Str.toLowerCase(name))(Str.toLowerCase(file)),
    ),
    Option.map(Str.slice(name.length)),
    Option.filter((rest) => SEPARATOR.test(rest)),
  );

const platformPart = (asset: string, names: readonly string[]): string =>
  pipe(
    names,
    Arr.findFirst((name) => restAfter(asset, name)),
    Option.getOrElse(() => asset),
  );

const kindOf = (patterns: Patterns, text: string): Option.Option<string> =>
  pipe(
    patterns,
    Arr.findFirst(([, pattern]) => pattern.test(text)),
    Option.map(([kind]) => kind),
  );

const formatScore = (os: Os, asset: string): Option.Option<number> =>
  pipe(
    FORMATS,
    Arr.findFirst(([pattern]) => pattern.test(asset)),
    Option.flatMap(([, score]) => score(os)),
  );

const matched = (
  kind: Option.Option<string>,
  wanted: string,
  score: number,
): Option.Option<number> =>
  Option.match(kind, {
    onNone: () => Option.some(NOTHING),
    onSome: (found) => Option.liftPredicate(score, () => found === wanted),
  });

const osScore = (kind: Option.Option<string>, wanted: string): Option.Option<number> =>
  pipe(
    kind,
    Option.filter((found) => found === wanted),
    Option.as(OS_MATCH),
  );

const libcScore = (os: Os, part: string): number =>
  pipe(
    PREFERRED_LIBC[os],
    Option.flatMap((preferred) =>
      Option.map(kindOf(LIBC_PATTERNS, part), (kind) =>
        Bool.match(kind === preferred, { onTrue: () => LIBC_MATCH, onFalse: () => LIBC_OTHER }),
      ),
    ),
    Option.getOrElse(() => NOTHING),
  );

const bonus = (condition: boolean, score: number): number =>
  Bool.match(condition, { onTrue: () => score, onFalse: () => NOTHING });

const scoreOf = (
  target: Target,
  names: readonly string[],
  asset: string,
): Option.Option<number> => {
  const part = platformPart(asset, names);
  const named = pipe(
    names,
    Arr.some((name) => Option.isSome(restAfter(asset, name))),
  );
  const os = kindOf(OS_PATTERNS, part);
  const arch = kindOf(ARCH_PATTERNS, part);
  return pipe(
    Option.all([
      formatScore(target.os, asset),
      osScore(os, target.os),
      matched(arch, target.arch, ARCH_MATCH),
    ]),
    Option.map(Num.sumAll),
    Option.map(
      (score) =>
        score +
        libcScore(target.os, part) +
        bonus(named, NAME_MATCH) +
        bonus(DEBUG.test(part), DEBUG_BUILD),
    ),
    Option.filter((score) => score > NOTHING),
  );
};

const byScore = Order.mapInput(Order.flip(Order.Number), ([score]: Scored) => score);

const byLength = Order.mapInput(Order.Number, ([, asset]: Scored) => asset.length);

const byName = Order.mapInput(Order.String, ([, asset]: Scored) => asset);

/** @internal */
export const pickAsset = (
  platform: string,
  names: readonly string[],
  assets: readonly string[],
): Option.Option<string> =>
  Option.flatMap(targetOf(platform), (target) =>
    pipe(
      assets,
      Arr.map((asset) =>
        Option.map(scoreOf(target, names, asset), (score): Scored => [score, asset]),
      ),
      Arr.getSomes,
      Arr.sortBy(byScore, byLength, byName),
      Arr.head,
      Option.map(([, asset]) => asset),
    ),
  );
