import { kmBetween, type Located } from "./nearness.ts";

// Whether two Ideas could be one place saved twice. It only decides what is asked ("Same place?"):
// neighbours are close too, so nobody but the user can tell.

/** This close to each other they can be the same place under two spellings. */
const SAME_SPOT_KM = 0.06;
/** With the same name they can be this far apart: a big park, or a source that is off. */
const SAME_NAME_KM = 2;
/** Shorter words ("the", "art", "temple" has 6) say too little about a place. */
const TELLING = 4;

/** Words any two places can share. */
const COMMON = new Set(
  "market museum temple shrine station castle tower park street store shop restaurant cafe hotel house garden village beach city town square palace national".split(
    " ",
  ),
);

const plain = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const letters = (name: string) => plain(name).replace(/[^\p{L}\p{N}]/gu, "");
const words = (name: string) =>
  plain(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= TELLING && !COMMON.has(word));

type Named = Located & { name: string };

export function maybeSamePlace(a: Named, b: Named): boolean {
  const km = kmBetween(a, b);
  if (km === null || km > SAME_NAME_KM) return false;
  const [one, two] = [letters(a.name), letters(b.name)];
  if (!one || !two) return false;
  if (one === two) return true;
  if (km > SAME_SPOT_KM) return false;
  const others = words(b.name);
  return one.includes(two) || two.includes(one) || words(a.name).some((word) => others.includes(word));
}
