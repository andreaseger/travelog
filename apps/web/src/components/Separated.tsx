import { Fragment, type ReactNode } from "react";

/**
 * The separator in meta lines ("10 h 50 · Korean Air"). The no-break space keeps the dot with the
 * item before it, so a wrapped line never starts with a dot.
 */
export const SEPARATOR = "\u00a0· ";

type Unset = false | null | undefined | "";
const isSet = <T,>(part: T): part is Exclude<T, Unset> =>
  part !== null && part !== undefined && part !== false && part !== "";

/** The parts that are set, as one string: `separated(["Osaka", isTravelDay && "Travel Day"])`. */
export function separated(parts: readonly (string | false | null | undefined)[]): string {
  return parts.filter(isSet).join(SEPARATOR);
}

/** The same for parts that are elements, such as a mono time. Needs an inline (not flex) parent. */
export function Separated({ parts }: { parts: readonly ReactNode[] }) {
  return parts.filter(isSet).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && SEPARATOR}
      {part}
    </Fragment>
  ));
}
