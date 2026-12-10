import { describe, expect, it } from "vitest";
import {
  cleanSenses,
  exampleRequestSchema,
  exampleUserMessage,
  SENSES_MAX,
  sensesRequestSchema,
  type Sense,
} from "@/lib/items/word-ai";

const sense = (uzbek: string, over: Partial<Sense> = {}): Sense => ({
  uzbek,
  part_of_speech: "noun",
  level: "b1",
  gloss_uz: "",
  example_en: "",
  example_uz: "",
  notes: "",
  ...over,
});

describe("cleanSenses", () => {
  it("drops empty and duplicate translations, normalises the level", () => {
    const out = cleanSenses([
      sense(" kitob "),
      sense(""),
      sense("Kitob"),
      sense("band qilmoq", { level: "a2 " }),
    ]);
    expect(out.map((s) => [s.uzbek, s.level])).toEqual([
      ["kitob", "B1"],
      ["band qilmoq", "A2"],
    ]);
  });

  it(`keeps at most ${SENSES_MAX}`, () => {
    expect(cleanSenses(Array.from({ length: 8 }, (_, i) => sense(`m${i}`)))).toHaveLength(SENSES_MAX);
  });
});

describe("requests", () => {
  it("validates the word", () => {
    expect(sensesRequestSchema.safeParse({ english: "  book " })).toMatchObject({
      success: true,
      data: { english: "book" },
    });
    expect(sensesRequestSchema.safeParse({ english: "" }).success).toBe(false);
    expect(sensesRequestSchema.safeParse({ english: "x".repeat(81) }).success).toBe(false);
  });

  it("asks for a new example that avoids the ones already seen", () => {
    const r = exampleRequestSchema.parse({
      english: "book",
      uzbek: "band qilmoq",
      part_of_speech: "verb",
      avoid: ["I booked a table.", ""],
    });
    const msg = exampleUserMessage(r);
    expect(msg).toContain('<meaning_uz>"band qilmoq"</meaning_uz>');
    expect(msg).toContain('<avoid>["I booked a table."]</avoid>');
    expect(msg).not.toContain("<level>");
  });

  it("needs a meaning to write an example for", () => {
    expect(exampleRequestSchema.safeParse({ english: "book", uzbek: "" }).success).toBe(false);
  });
});
