import manifest from "#package.json" with { type: "json" };

import { exposes } from "./guard.ts";

/** @hime5 vpa-lintframe.addon.framed.framed-addon */
export interface FramedAddon {
  readonly vpaLintframeVersion: () => string;
  readonly recordSpans: () => void;
  readonly takeSpans: () => string;
}

/** @hime5 vpa-lintframe.addon.framed.is-framed-addon */
export const isFramedAddon = exposes<FramedAddon>([
  "vpaLintframeVersion",
  "recordSpans",
  "takeSpans",
]);

export const isOfThisVersion = (addon: FramedAddon): boolean =>
  addon.vpaLintframeVersion() === manifest.version;

export const madeByOtherVersion = (addon: FramedAddon): string =>
  `vpa-lintframe ${addon.vpaLintframeVersion()} で作ってあり、${manifest.version} と合わない。作り直す`;
