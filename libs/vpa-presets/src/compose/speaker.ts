import { Array as Arr, pipe } from "effect";

/** @hime5 vpa-presets.compose.speaker */
export interface Speaker {
  readonly isRepository: boolean;
  readonly name: string;
  readonly directory: string;
  readonly target: string;
  readonly reason: string;
}

/** @hime5 vpa-presets.compose.spoken */
interface Spoken {
  readonly by: Speaker;
}

/** @hime5 vpa-presets.compose.every-preset */
const EVERY_PRESET = "*";

export const isDirect = ({ reason }: Speaker): boolean => reason === "";

export const isPart = ({ target, reason }: Speaker): boolean => target === "" && reason !== "";

export const names = ({ target }: Speaker, { name }: Speaker): boolean =>
  Arr.contains([name, EVERY_PRESET], target);

export const relaxes = (by: Speaker, other: Speaker): boolean => {
  const isBelow = by.isRepository && !other.isRepository;
  const isBeside = by.isRepository === other.isRepository && isPart(other);
  return names(by, other) && (isBelow || isBeside);
};

export const isHeardIn =
  (others: readonly Spoken[]) =>
  ({ by }: Spoken): boolean =>
    by.target === "" ||
    pipe(
      others,
      Arr.some((other) => relaxes(by, other.by) && isHeardIn(others)(other)),
    );
