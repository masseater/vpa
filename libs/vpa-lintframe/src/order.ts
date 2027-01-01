import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Order } from "effect";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 vpa-lintframe.order.whole-file */
const WHOLE_FILE = 0;

const by = (read: (finding: Finding) => string): Order.Order<Finding> =>
  Order.mapInput(Order.String, read);

const byNumber = (read: (finding: Finding) => number | undefined): Order.Order<Finding> =>
  Order.mapInput(Order.Number, (finding: Finding) => read(finding) ?? WHOLE_FILE);

/** @internal */
export const inOrder: (findings: readonly Finding[]) => readonly Finding[] = Arr.sortBy(
  by(({ file }) => file),
  byNumber(({ line }) => line),
  byNumber(({ column }) => column),
  by(({ message }) => message),
  by(({ rule }) => rule),
);
