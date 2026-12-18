/**
 * Text for matching: decomposed, without accents and case, punctuation and spaces as one space.
 * "Zürich" and "zurich" fold alike; so do "Xi'an" and "xi an". Scripts without case (大阪) only
 * lose their combining marks.
 */
export function fold(text: string) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[ßøłđæœı]/g, (c) => FOLD_LETTERS[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
// Letters NFKD leaves whole.
const FOLD_LETTERS: Record<string, string> = { ß: "ss", ø: "o", ł: "l", đ: "d", æ: "ae", œ: "oe", ı: "i" };
