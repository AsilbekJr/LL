import type { ReviewResult } from "@/lib/srs/types";
import type { TypedVerdict } from "./answer";

/**
 * Yordam narvoni: when the learner cannot recall a typed answer, the answer
 * is not shown at once. Each step reveals a bit more:
 *   1 — first letter of every word + the letter count:  p _ _ _ _ _ _ _  (8)
 *   2 — about half of every word:                        post_ _ _ _
 *   3 — the whole answer (the card is failed; the learner retypes it)
 */
export const HINT_STEPS = 3;
/** The step that shows the whole answer. */
export const REVEAL_STEP = HINT_STEPS;
/** Correct retypes required after the answer was revealed. */
export const RETYPE_COUNT = 2;

/** The form the hint is built from: "postpone (sth), delay" → "postpone". */
export function hintForm(expected: string): string {
  const noParens = expected.replace(/\([^)]*\)/g, " ");
  const first = noParens.split(/[,;/]/)[0] ?? noParens;
  const form = first.replace(/\s+/g, " ").trim();
  return form || expected.trim();
}

const isLetter = (ch: string) => /\p{L}|\p{N}/u.test(ch);

/** Letters shown in a word of `len` letters at `step` (1 → first letter, 2 → about half). */
function shownLetters(len: number, step: number): number {
  if (step <= 0) return 0;
  if (step === 1) return Math.min(1, len);
  if (step === 2) return len <= 2 ? 1 : Math.ceil(len / 2);
  return len;
}

/**
 * The masked answer for a hint step. Hidden letters become "_" (separated by
 * thin spaces so they can be counted); spaces, hyphens and apostrophes stay.
 */
export function maskAnswer(expected: string, step: number): string {
  const form = hintForm(expected);
  if (step >= REVEAL_STEP) return form;
  return form
    .split(" ")
    .map((word) => {
      const len = [...word].filter(isLetter).length;
      const show = shownLetters(len, step);
      let seen = 0;
      const out: string[] = [];
      for (const ch of word) {
        if (!isLetter(ch)) out.push(ch);
        else out.push(seen++ < show ? ch : "_");
      }
      return out.join("").replace(/_(?=_)/g, "_ ");
    })
    .join("   ");
}

/** Letters in the answer (for the "(8)" count). */
export function letterCount(expected: string): number {
  return [...hintForm(expected)].filter(isLetter).length;
}

/**
 * The grade for a typed answer given how much help was used:
 *   no help: correct → good, typo → hard
 *   1 hint:  hard
 *   2+ hints, the answer revealed, or wrong: again
 */
export function gradeWithHints(verdict: TypedVerdict, hintsUsed: number): ReviewResult {
  if (verdict === "wrong" || hintsUsed >= 2) return "again";
  if (hintsUsed === 1) return "hard";
  return verdict === "correct" ? "good" : "hard";
}
