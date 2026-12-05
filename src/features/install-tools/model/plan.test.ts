import { describe, expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";

import { planTools } from "./plan.ts";

describe("planTools", () => {
  it.effect("leaves the URL to the release listing when assets are left out", () =>
    Effect.gen(function* plansAListedTool() {
      const planned = yield* planTools({ "owner/demo": { version: "1.2.3" } }, "linux-x64");

      expect(planned).toStrictEqual([
        {
          name: "owner/demo",
          version: "1.2.3",
          platform: "linux-x64",
          url: Option.none(),
          bins: ["demo"],
        },
      ]);
    }),
  );

  it.effect("asks for assets when the tool is not a GitHub release", () =>
    Effect.gen(function* asksForAssets() {
      const failure = yield* planTools(
        { dotnet: { version: "1.0.0", base: "https://example.com/{version}" } },
        "linux-x64",
      ).pipe(Effect.flip);

      expect(failure.message).toContain('needs "assets"');
    }),
  );
});
