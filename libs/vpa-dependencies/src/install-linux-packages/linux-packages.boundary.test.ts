import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Option,
  Path,
  Ref,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import { installLinuxPackages } from "./linux-packages.ts";

/** @hime5 vpa-dependencies.test.linux-packages.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-dependencies.test.linux-packages.answer */
type Answer = (command: string, earlier: readonly string[]) => string;

/** @hime5 vpa-dependencies.test.linux-packages.machine */
interface Machine {
  readonly answer: Answer;
  readonly environment?: Readonly<Record<string, string>>;
}

/** @hime5 vpa-dependencies.test.linux-packages.outcome */
interface Outcome {
  readonly installed: Option.Option<number>;
  readonly message: string;
  readonly changes: readonly string[];
}

/** @hime5 vpa-dependencies.test.linux-packages.list */
const LIST = "bash\n\n  demo \n";

/** @hime5 vpa-dependencies.test.linux-packages.count */
const COUNT = 2;

/** @hime5 vpa-dependencies.test.linux-packages.unattended */
const UNATTENDED = "env DEBIAN_FRONTEND=noninteractive LC_ALL=C apt-get -qq";

/** @hime5 vpa-dependencies.test.linux-packages.update */
const UPDATE = `${UNATTENDED} update`;

/** @hime5 vpa-dependencies.test.linux-packages.install */
const INSTALL = `${UNATTENDED} install -y bash demo`;

/** @hime5 vpa-dependencies.test.linux-packages.nothing-done */
const NOTHING_DONE: Outcome = { installed: Option.none(), message: "", changes: [] };

const rootWith = (list: string): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* root() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" });
    yield* fs.makeDirectory(path.join(directory, ".github"));
    yield* fs.writeFileString(path.join(directory, ".github", "linux-packages.txt"), list);
    return directory;
  }).pipe(Effect.orDie);

const spawnerOn = (
  real: ChildProcessSpawner.ChildProcessSpawner["Service"],
  commands: Ref.Ref<readonly string[]>,
  answer: Answer,
): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make((command) =>
    Effect.gen(function* spawn() {
      if (!ChildProcess.isStandardCommand(command)) {
        return yield* real.spawn(command);
      }
      const words = Arr.join([command.command, ...pipe(command.args, Arr.map(String))], " ");
      const line = Str.replace("sudo -n ", "")(words);
      const earlier = yield* Ref.getAndUpdate(commands, Arr.append(line));
      const script = answer(line, earlier);
      return yield* real.spawn(ChildProcess.make("sh", ["-c", script], command.options));
    }),
  );

/** @hime5 vpa-dependencies.test.linux-packages.passing-time */
const passingTime = TestClock.withLive(Effect.sleep("5 millis")).pipe(
  Effect.andThen(TestClock.adjust("2 seconds")),
  Effect.forever,
);

const installOn = ({
  answer,
  environment = {},
}: Machine): Effect.Effect<Outcome, never, FixtureServices> =>
  Effect.gen(function* install() {
    const real = yield* ChildProcessSpawner.ChildProcessSpawner;
    const commands = yield* Ref.make<readonly string[]>([]);
    const root = yield* rootWith(LIST);
    const result = yield* installLinuxPackages(root).pipe(
      Effect.provideService(
        ChildProcessSpawner.ChildProcessSpawner,
        spawnerOn(real, commands, answer),
      ),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromEnvRecord(environment),
      ),
      Effect.match({
        onFailure: ({ message }) => ({ installed: Option.none<number>(), message }),
        onSuccess: (installed) => ({ installed, message: "" }),
      }),
      Effect.raceFirst(passingTime),
    );
    const ran = yield* Ref.get(commands);
    const changes = pipe(ran, Arr.filter(Str.startsWith("env ")));
    return { ...result, changes };
  });

const dpkgSays =
  (statuses: readonly string[], apt: Answer = () => "true"): Answer =>
  (command, earlier) => {
    if (Str.startsWith("dpkg-query ")(command)) {
      return Arr.join(["cat <<END", ...statuses, "END", "exit 1"], "\n");
    }
    return apt(command, earlier);
  };

const countOf = (commands: readonly string[], command: string): number =>
  pipe(
    commands,
    Arr.filter((earlier) => earlier === command),
    Arr.length,
  );

const heldFor =
  (tries: number): Answer =>
  (command, earlier) => {
    if (Str.startsWith("apt-get ")(command)) {
      return "echo 'Inst demo (1.0 stable)'";
    }
    if (countOf(earlier, command) < tries) {
      return "echo 'E: Could not get lock /var/lib/dpkg/lock-frontend.' >&2; exit 100";
    }
    return "true";
  };

/** @hime5 vpa-dependencies.test.linux-packages.leaves-a-full-machine */
const leavesAFullMachine = Effect.gen(function* leavesAFullMachine() {
  const outcome = yield* installOn({
    answer: dpkgSays(["bash installed", "demo installed"], () => "echo 'Inst bash'"),
  });
  deepStrictEqual(outcome, NOTHING_DONE);
});

/** @hime5 vpa-dependencies.test.linux-packages.installs-a-removed-package */
const installsARemovedPackage = Effect.gen(function* installsARemovedPackage() {
  const outcome = yield* installOn({
    answer: dpkgSays(["bash installed", "demo config-files"], () => "echo 'Inst demo'"),
  });
  deepStrictEqual(outcome, {
    installed: Option.some(COUNT),
    message: "",
    changes: [UPDATE, INSTALL],
  });
});

/** @hime5 vpa-dependencies.test.linux-packages.accepts-another-name */
const acceptsAnotherName = Effect.gen(function* acceptsAnotherName() {
  const outcome = yield* installOn({ answer: dpkgSays(["bash installed"]) });
  deepStrictEqual(outcome, NOTHING_DONE);
});

/** @hime5 vpa-dependencies.test.linux-packages.waits-for-another-apt */
const waitsForAnotherApt = Effect.gen(function* waitsForAnotherApt() {
  const outcome = yield* installOn({ answer: dpkgSays(["bash installed"], heldFor(COUNT)) });
  deepStrictEqual(outcome, {
    installed: Option.some(COUNT),
    message: "",
    changes: [UPDATE, UPDATE, UPDATE, INSTALL, INSTALL, INSTALL],
  });
});

/** @hime5 vpa-dependencies.test.linux-packages.says-what-to-run */
const saysWhatToRun = Effect.gen(function* saysWhatToRun() {
  const refusal = "echo 'sudo: a password is required' >&2; exit 1";
  const { installed, message, changes } = yield* installOn({
    answer: dpkgSays(["bash installed"], () => refusal),
  });
  deepStrictEqual({ installed, changes }, { installed: Option.none(), changes: [UPDATE] });
  assertTrue(Str.includes('run "sudo apt-get install bash demo" yourself')(message));
  assertTrue(Str.includes("sudo: a password is required")(message));
});

/** @hime5 vpa-dependencies.test.linux-packages.leaves-another-system */
const leavesAnotherSystem = Effect.gen(function* leavesAnotherSystem() {
  const outcome = yield* installOn({ answer: () => "exit 127" });
  deepStrictEqual(outcome, NOTHING_DONE);
});

/** @hime5 vpa-dependencies.test.linux-packages.leaves-ci */
const leavesCi = Effect.gen(function* leavesCi() {
  const outcome = yield* installOn({
    answer: dpkgSays(["bash installed"], () => "echo 'Inst demo'"),
    environment: { CI: "true" },
  });
  deepStrictEqual(outcome, NOTHING_DONE);
});

/** @hime5 vpa-dependencies.test.linux-packages.knows-this-machine */
const knowsThisMachine = Effect.gen(function* knowsThisMachine() {
  const root = yield* rootWith("bash\n\n  coreutils \n");
  const installed = yield* installLinuxPackages(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({})),
  );
  deepStrictEqual(installed, Option.none());
});

/** @hime5 vpa-dependencies.test.linux-packages.needs-a-list */
const needsAList = Effect.gen(function* needsAList() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" });
  const installed = yield* installLinuxPackages(root);
  deepStrictEqual(installed, Option.none());
});

layer(nodeLayer)("vpa install installs the apt packages of .github/linux-packages.txt", (it) => {
  const onLinux = it.effect.runIf(process.platform === "linux");

  onLinux("leaves a machine alone that has every package", () => leavesAFullMachine);

  onLinux(
    "installs a package again that was removed and left its configuration",
    () => installsARemovedPackage,
  );

  onLinux(
    "installs nothing for a name that dpkg does not know when apt would change nothing",
    () => acceptsAnotherName,
  );

  onLinux("waits while another apt holds the lock", () => waitsForAnotherApt);

  onLinux("says what to run by hand when it may not act as root", () => saysWhatToRun);

  onLinux("leaves a system without dpkg alone", () => leavesAnotherSystem);

  onLinux("leaves the packages of a job in CI to its setup action", () => leavesCi);

  onLinux("reads the answer of the dpkg of this machine", () => knowsThisMachine);

  it.effect("does nothing when the repository lists no packages", () => needsAList);
});
