/**
 * @hime5 vpa-dependencies.operating-system.os
 * @internal
 */
export const OS = { linux: "linux", darwin: "darwin", win32: "win32" } as const;

/** @internal */
export type Os = keyof typeof OS;

/**
 * @hime5 vpa-dependencies.operating-system.platforms
 * @internal
 */
export const PLATFORMS = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
  "win32-arm64",
] as const;
