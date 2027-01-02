import { addonTasks, addonTest } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: {
    oracles: true,
    "published-library": { installSize: "12 MB" },
  },
  pack: await library({ directory: import.meta.dirname }),
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 600_000,
  },
  run: {
    tasks: {
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "node bin/build-addon.ts",
        release: true,
      })),
      test: addonTest(),
    },
  },
});
