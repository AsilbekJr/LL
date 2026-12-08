import { describe, expect, it } from "vitest";
import {
  eveningSlot,
  isRelearnDue,
  nextRelearn,
  NO_RELEARN,
  RELEARN_GAP_MS,
  relearnSummary,
  relearnWhen,
} from "@/lib/srs/relearn";

const TZ = "Asia/Tashkent"; // UTC+5, no DST
const at = (local: string) => new Date(`${local}+05:00`);

describe("eveningSlot", () => {
  it("is 20:00 when that is 4+ hours away", () => {
    expect(eveningSlot(at("2026-12-08T10:00:00"), TZ)!.toISOString()).toBe(
      at("2026-12-08T20:00:00").toISOString(),
    );
  });
  it("is 4 hours later in the afternoon", () => {
    expect(eveningSlot(at("2026-12-08T18:00:00"), TZ)!.toISOString()).toBe(
      at("2026-12-08T22:00:00").toISOString(),
    );
  });
  it("is null when it would be after 23:30", () => {
    expect(eveningSlot(at("2026-12-08T19:31:00"), TZ)).toBeNull();
    expect(eveningSlot(at("2026-12-08T19:30:00"), TZ)).not.toBeNull();
  });
});

describe("isRelearnDue", () => {
  const now = at("2026-12-08T12:00:00");
  it("is due when the time has come today", () => {
    expect(
      isRelearnDue({ relearnStep: 1, relearnAt: at("2026-12-08T11:50:00").toISOString() }, now, TZ),
    ).toBe(true);
  });
  it("waits for the time", () => {
    expect(
      isRelearnDue({ relearnStep: 1, relearnAt: at("2026-12-08T12:10:00").toISOString() }, now, TZ),
    ).toBe(false);
  });
  it("ignores a return left over from an earlier day", () => {
    expect(
      isRelearnDue({ relearnStep: 2, relearnAt: at("2026-12-07T20:00:00").toISOString() }, now, TZ),
    ).toBe(false);
  });
  it("is never due without a step", () => {
    expect(isRelearnDue(NO_RELEARN, now, TZ)).toBe(false);
  });
});

describe("nextRelearn", () => {
  const now = at("2026-12-08T10:00:00");
  const base = { now, tz: TZ, relearnReview: false, wasNew: false };
  const soon = new Date(now.getTime() + RELEARN_GAP_MS).toISOString();

  it("the first encounter of a new card starts at step 0", () => {
    expect(nextRelearn({ ...base, before: NO_RELEARN, result: null, wasNew: true })).toEqual({
      relearnStep: 0,
      relearnAt: null,
    });
  });
  it("an encounter of a studied card changes nothing", () => {
    expect(nextRelearn({ ...base, before: NO_RELEARN, result: null })).toEqual(NO_RELEARN);
  });
  it("the first graded success schedules the 10-minute return", () => {
    expect(nextRelearn({ ...base, before: { relearnStep: 0, relearnAt: null }, result: "good" })).toEqual({
      relearnStep: 1,
      relearnAt: soon,
    });
    expect(
      nextRelearn({ ...base, before: { relearnStep: 0, relearnAt: null }, result: "hard" }).relearnStep,
    ).toBe(1);
  });
  it("a miss before the first success keeps waiting at step 0", () => {
    expect(nextRelearn({ ...base, before: { relearnStep: 0, relearnAt: null }, result: "again" })).toEqual({
      relearnStep: 0,
      relearnAt: null,
    });
  });
  it("passing the 10-minute return schedules the evening", () => {
    const r = nextRelearn({
      ...base,
      relearnReview: true,
      before: { relearnStep: 1, relearnAt: soon },
      result: "good",
    });
    expect(r).toEqual({ relearnStep: 2, relearnAt: at("2026-12-08T20:00:00").toISOString() });
  });
  it("too late for an evening return: done", () => {
    const late = at("2026-12-08T21:00:00");
    expect(
      nextRelearn({
        ...base,
        now: late,
        relearnReview: true,
        before: { relearnStep: 1, relearnAt: soon },
        result: "good",
      }),
    ).toEqual(NO_RELEARN);
  });
  it("passing the evening return finishes", () => {
    expect(
      nextRelearn({
        ...base,
        relearnReview: true,
        before: { relearnStep: 2, relearnAt: soon },
        result: "hard",
      }),
    ).toEqual(NO_RELEARN);
  });
  it("missing a return brings it back in 10 minutes at the same step", () => {
    expect(
      nextRelearn({
        ...base,
        relearnReview: true,
        before: { relearnStep: 2, relearnAt: soon },
        result: "again",
      }),
    ).toEqual({ relearnStep: 2, relearnAt: soon });
  });
  it("a normal review of a word in step 1 or 2 changes nothing", () => {
    const before = { relearnStep: 1, relearnAt: soon };
    expect(nextRelearn({ ...base, before, result: "good" })).toEqual(before);
  });
});

describe("relearnSummary", () => {
  const now = at("2026-12-08T12:00:00");
  it("counts ready and waiting words and finds the next return", () => {
    const s = relearnSummary(
      [
        { item_id: "a", relearn_at: at("2026-12-08T11:55:00").toISOString() },
        { item_id: "b", relearn_at: at("2026-12-08T12:07:00").toISOString() },
        { item_id: "c", relearn_at: at("2026-12-08T20:00:00").toISOString() },
        { item_id: "a", relearn_at: at("2026-12-08T20:00:00").toISOString() },
      ],
      now,
    );
    expect(s).toEqual({ ready: 1, waiting: 2, nextAt: at("2026-12-08T12:07:00").toISOString() });
  });
  it("is empty without rows", () => {
    expect(relearnSummary([], now)).toEqual({ ready: 0, waiting: 0, nextAt: null });
  });
});

describe("relearnSummary with today's plan", () => {
  const now = at("2026-12-08T12:00:00");
  it("leaves out words that fell back into today's plan", () => {
    const rows = [
      { item_id: "a", relearn_at: at("2026-12-08T11:55:00").toISOString(), due_date: "2026-12-08" },
      { item_id: "b", relearn_at: at("2026-12-08T11:55:00").toISOString(), due_date: "2026-12-09" },
    ];
    expect(relearnSummary(rows, now, "2026-12-08").ready).toBe(1);
  });
});

describe("relearnWhen", () => {
  it("gives minutes and the local clock", () => {
    expect(relearnWhen(at("2026-12-08T20:00:00").toISOString(), at("2026-12-08T19:52:30"), TZ)).toEqual({
      minutes: 8,
      clock: "20:00",
    });
  });
});
