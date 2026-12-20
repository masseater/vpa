import { defineConfig as defineViteConfig } from "vite-plus";
import type { ViteUserConfigExport } from "vite-plus";

export const defineConfig = <const Config extends ViteUserConfigExport>(
  config: Config,
): ReturnType<typeof defineViteConfig<Config>> => defineViteConfig(config);
