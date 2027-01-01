import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Record as Rec, Result, String as Str, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import type { Settings } from "#/settings.ts";

import type { Lock } from "./lock.ts";
import { replacedPins } from "./replaced-pins.ts";

/** @hime5 vpa-dependencies.test.replaced-pins.runs */
const RUNS = 300;

/** @hime5 vpa-dependencies.test.replaced-pins.seed */
const SEED = 1;

/** @hime5 vpa-dependencies.test.replaced-pins.sha256-length */
const SHA256_LENGTH = 64;

/** @hime5 vpa-dependencies.test.replaced-pins.sha256 */
const SHA256 = Str.repeat(SHA256_LENGTH)("3");

/** @hime5 vpa-dependencies.test.replaced-pins.states */
const STATES = ["left out", "with sha256", "without sha256"] as const;

/** @hime5 vpa-dependencies.test.replaced-pins.release */
const RELEASE: readonly string[] = [
  "https://github.com/acme/demo/releases/download/v1.0.0/demo_1.0.0_linux_amd64.tar.gz",
  "https://github.com/acme/demo/releases/download/v1.2.3/demo-1.2.3-darwin-arm64.tar.gz",
];

/** @hime5 vpa-dependencies.test.replaced-pins.urls */
const URLS = {
  "acme/demo": RELEASE,
  mirror: RELEASE,
  tagged: [
    "https://github.com/acme/demo/releases/download/demo-1.0.0/demo.tar.gz",
    "https://github.com/acme/demo/releases/download/demo-1.2.3/demo-mac.tar.gz",
  ],
  "shared-demo": [
    "https://files.example.com/demo-1.0.0.tar.gz",
    "https://files.example.com/mac-1.2.3.tar.gz",
  ],
  "shared-helper": ["https://files.example.com/helper-1.2.3.tar.gz"],
};

/** @hime5 vpa-dependencies.test.replaced-pins.unrelated */
const UNRELATED: readonly string[] = [
  "https://files.example.com/unknown-1.2.3.tar.gz",
  "https://github.com/acme/demo-extra/releases/download/v1.2.3/demo.tar.gz",
];

type State = (typeof STATES)[number];

type Name = keyof typeof URLS;

/** @hime5 vpa-dependencies.test.replaced-pins.plan */
interface Plan {
  readonly states: Readonly<Record<Name, State>>;
  readonly isListed: boolean;
}

const sourceOf = (name: Name, isListed: boolean): Settings[string] => {
  const release = "https://github.com/acme/demo/releases/download";
  const version = "1.2.3";
  const sources: Readonly<Record<Name, Settings[string]>> = {
    "acme/demo": { version, assets: { "linux-x64": "demo_{version}_linux_amd64.tar.gz" } },
    mirror: { version, base: `${release}/v{version}`, assets: { "linux-x64": "demo.tar.gz" } },
    tagged: { version, base: `${release}/demo-{version}`, assets: { "linux-x64": "demo.tar.gz" } },
    "shared-demo": {
      version,
      base: "https://files.example.com",
      assets: { "linux-x64": "demo-{version}.tar.gz", "darwin-arm64": "mac-{version}.tar.gz" },
    },
    "shared-helper": {
      version,
      base: "https://files.example.com",
      assets: { "linux-x64": "helper-{version}.tar.gz" },
    },
  };
  if (name === "acme/demo" && isListed) {
    return { version };
  }
  return sources[name];
};

/** @hime5 vpa-dependencies.test.replaced-pins.names */
const NAMES = Rec.keys(URLS);

const namesIn = ({ states }: Plan, state: State): readonly Name[] =>
  pipe(
    NAMES,
    Arr.filter((name) => states[name] === state),
  );

const settingsOf = (plan: Plan): Settings => {
  const valued = pipe(
    namesIn(plan, "with sha256"),
    Arr.map((name) => {
      const { version, base, assets } = sourceOf(name, plan.isListed);
      return [name, { version, base, assets, sha256: { "linux-x64": SHA256 } }] as const;
    }),
  );
  const locked = pipe(
    namesIn(plan, "without sha256"),
    Arr.map((name) => [name, sourceOf(name, plan.isListed)] as const),
  );
  return Rec.fromEntries([...valued, ...locked]);
};

const urlsOf = (names: readonly Name[]): readonly string[] =>
  pipe(
    names,
    Arr.flatMap((name) => URLS[name]),
  );

/** @hime5 vpa-dependencies.test.replaced-pins.every-url */
const EVERY_URL = pipe([...urlsOf(NAMES), ...UNRELATED], Arr.dedupe);

const lockOf = (urls: readonly string[]): Lock =>
  pipe(
    urls,
    Arr.map((url) => [url, SHA256] as const),
    Rec.fromEntries,
  );

const replacedBy = (plan: Plan, lock: Lock): unknown =>
  Result.try(() => replacedPins(settingsOf(plan), lock)).pipe(Result.getOrElse(String));

/** @hime5 vpa-dependencies.test.replaced-pins.state-arb */
const stateArb = constantFrom(...STATES);

/** @hime5 vpa-dependencies.test.replaced-pins.states-arb */
const statesArb = record({
  "acme/demo": stateArb,
  mirror: stateArb,
  tagged: stateArb,
  "shared-demo": stateArb,
  "shared-helper": stateArb,
});

oracleProperty({
  id: "vpa-dependencies.replaced-pins.only-of-tools-with-sha256",
  owns: ["src/install-tools/replaced-pins.ts#replacedPins"],
  law: {
    statement:
      "The lock entries that sha256 in the settings replaces are those of every version of a tool with sha256, except the ones that a tool without sha256 can read. Entries that belong to no tool of the settings stay.",
    authority:
      "libs/vpa-dependencies/skills/install-cli-tools/SKILL.md, section Write the sha256 yourself",
    limits:
      "Evaluated on five tools of three download sites, two of which share a release and two a site.",
  },
  histories: {
    arbitrary: record({ isListed: boolean(), states: statesArb }),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: (plan) => {
    const replaced = urlsOf(namesIn(plan, "with sha256"));
    const needed = urlsOf(namesIn(plan, "without sha256"));
    return lockOf(pipe(EVERY_URL, Arr.intersection(replaced), Arr.difference(needed)));
  },
  driver: (plan, observe) => {
    observe("replaced", replacedBy(plan, lockOf(EVERY_URL)));
  },
  check: (_plan, observations, expected) =>
    differs("replaced", "only entries that no tool reads any more go", observations, [
      { checkpoint: "replaced", value: expected },
    ]) ?? pass,
});
