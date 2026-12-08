import { dayInTz, startOfDayInTz } from "./dates";
import type { ReviewResult } from "./types";

/**
 * Birinchi kun qaytishlari (same-day relearning).
 *
 * A word seen for the first time comes back twice more on the same day,
 * so it is not left alone until tomorrow after a single look:
 *   step 0 — met (the encounter); the first graded success sets step 1
 *   step 1 — comes back ~10 minutes later (typed answer, hints allowed)
 *   step 2 — comes back in the evening (cloze), then the word is done
 * These same-day returns are practice: they never move the card on the
 * ladder or change its due date. A miss brings the step back in 10 minutes.
 */

export const RELEARN_GAP_MS = 10 * 60_000;
/** The evening return: not before this local hour… */
export const EVENING_HOUR = 20;
/** …and at least this long after the previous step. */
export const EVENING_MIN_GAP_MS = 4 * 60 * 60_000;
/** No evening return later than this local time (minutes after midnight); the word is done instead. */
export const LATEST_MINUTE = 23 * 60 + 30;

export interface RelearnState {
  /** null = not in same-day learning. */
  relearnStep: number | null;
  /** When the word comes back (ISO); null = not waiting. */
  relearnAt: string | null;
}

export const NO_RELEARN: RelearnState = { relearnStep: null, relearnAt: null };

/** The evening return after `now`, or null if it would be too late today. */
export function eveningSlot(now: Date, tz: string): Date | null {
  const day = dayInTz(now, tz);
  const start = startOfDayInTz(day, tz).getTime();
  const at = Math.max(start + EVENING_HOUR * 3_600_000, now.getTime() + EVENING_MIN_GAP_MS);
  if (at > start + LATEST_MINUTE * 60_000) return null;
  return new Date(at);
}

/** The word is waiting for a same-day return that is due now (and was set for today). */
export function isRelearnDue(s: RelearnState, now: Date, tz: string): boolean {
  if (s.relearnStep === null || !s.relearnAt) return false;
  const at = new Date(s.relearnAt);
  return at.getTime() <= now.getTime() && dayInTz(at, tz) === dayInTz(now, tz);
}

/**
 * Relearn state after an answer.
 * - `wasNew`: the card was new before this answer (its first encounter).
 * - `relearnReview`: the card was shown because a same-day return was due.
 */
export function nextRelearn(args: {
  before: RelearnState;
  result: ReviewResult | null;
  wasNew: boolean;
  relearnReview: boolean;
  now: Date;
  tz: string;
}): RelearnState {
  const { before, result, now, tz } = args;
  const soon = () => new Date(now.getTime() + RELEARN_GAP_MS).toISOString();

  if (result === null) return args.wasNew ? { relearnStep: 0, relearnAt: null } : before;

  if (args.relearnReview && before.relearnStep !== null && before.relearnStep >= 1) {
    if (result === "again") return { relearnStep: before.relearnStep, relearnAt: soon() };
    if (before.relearnStep === 1) {
      const evening = eveningSlot(now, tz);
      return evening ? { relearnStep: 2, relearnAt: evening.toISOString() } : NO_RELEARN;
    }
    return NO_RELEARN;
  }

  // First graded success after the encounter starts the same-day returns.
  if (before.relearnStep === 0 && result !== "again") return { relearnStep: 1, relearnAt: soon() };
  return before;
}

export interface RelearnSummary {
  /** Words whose same-day return is due now. */
  ready: number;
  /** Words waiting for a later return today. */
  waiting: number;
  /** The next return after now (ISO), or null. */
  nextAt: string | null;
}

/**
 * Today's same-day returns (rows already limited to today). A word due by
 * date today (a missed return falls back into today's plan) is reviewed
 * there, not as a return, so it is left out when `today` is given.
 */
export function relearnSummary(
  rows: { item_id: string; relearn_at: string | null; due_date?: string }[],
  now: Date,
  today?: string,
): RelearnSummary {
  const ready = new Set<string>();
  const waiting = new Set<string>();
  let next: number | null = null;
  for (const r of rows) {
    if (!r.relearn_at) continue;
    if (today && r.due_date && r.due_date <= today) continue;
    const t = new Date(r.relearn_at).getTime();
    if (t <= now.getTime()) ready.add(r.item_id);
    else {
      waiting.add(r.item_id);
      if (next === null || t < next) next = t;
    }
  }
  for (const id of ready) waiting.delete(id);
  return {
    ready: ready.size,
    waiting: waiting.size,
    nextAt: next === null ? null : new Date(next).toISOString(),
  };
}

/** Minutes until the next return and its local clock time (for "in 7 minutes" / "at 20:00"). */
export function relearnWhen(nextAt: string, now: Date, tz: string): { minutes: number; clock: string } {
  const minutes = Math.max(1, Math.ceil((Date.parse(nextAt) - now.getTime()) / 60_000));
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(
    new Date(nextAt),
  );
  return { minutes, clock };
}
