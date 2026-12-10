import { z } from "zod";

/**
 * Two small AI helpers for vocabulary cards (Gemini, best effort):
 *  - senses:  a word can mean several things — list them so the learner picks
 *             the one they met, and the card gets a matching example, part of
 *             speech, level and note.
 *  - example: "this example is hard / unclear / forgettable" — write a new one.
 * Shared by the API routes (prompts, schemas) and the client (fetch helpers).
 */

// ---------- Ma'nolar (senses) -------------------------------------------------

export const SENSES_MAX = 5;

export const sensesRequestSchema = z.object({ english: z.string().trim().min(1).max(80) });

export const senseSchema = z.object({
  uzbek: z.string().max(120),
  part_of_speech: z.string().max(60),
  level: z.string().max(4),
  gloss_uz: z.string().max(200),
  example_en: z.string().max(300),
  example_uz: z.string().max(400),
  notes: z.string().max(300),
});
export type Sense = z.infer<typeof senseSchema>;

export const sensesResponseSchema = z.object({ senses: z.array(senseSchema).max(10) });

export const SENSES_JSON_SCHEMA = {
  type: "object",
  required: ["senses"],
  properties: {
    senses: {
      type: "array",
      description: `The distinct meanings, most common first, at most ${SENSES_MAX}. Empty if not a real English word or phrase.`,
      items: {
        type: "object",
        required: ["uzbek", "part_of_speech", "level", "gloss_uz", "example_en", "example_uz", "notes"],
        properties: {
          uzbek: { type: "string", description: "Uzbek translation for THIS meaning (Latin), 1–3 words." },
          part_of_speech: {
            type: "string",
            description: "noun, verb, adjective, adverb, phrasal verb, idiom…",
          },
          level: { type: "string", description: "CEFR level of the word in this meaning: A1…C2." },
          gloss_uz: {
            type: "string",
            description: "When/how it is used in this meaning, Uzbek Latin, max 90 chars.",
          },
          example_en: {
            type: "string",
            description: "Short everyday English sentence that clearly shows THIS meaning.",
          },
          example_uz: { type: "string", description: "Natural Uzbek (Latin) translation of example_en." },
          notes: { type: "string", description: "One short practical tip in Uzbek Latin, max 110 chars." },
        },
      },
    },
  },
} as const;

export const SENSES_SYSTEM = `You help an Uzbek-speaking learner of English add a word to their vocabulary.
List the DISTINCT meanings of the given English word or phrase, the most common first, at most ${SENSES_MAX}.
- Merge near-identical meanings; keep only meanings a learner may really meet. A word with one meaning gets one item.
- A meaning in another part of speech is a separate item ("book" noun = kitob, "book" verb = band qilmoq).
- uzbek: everyday Uzbek translation in Latin script (o', g', sh, ch; no Cyrillic), 1–3 words, dictionary form
  (verbs end in -moq). Different meanings must have clearly different translations.
- part_of_speech: English, lower case.
- level: the CEFR level of the word in THIS meaning (A1…C2).
- gloss_uz: a short Uzbek explanation of when this meaning is used, so the learner can tell meanings apart.
- example_en: ONE natural, everyday sentence, max 12 words, at that level or easier, where the context makes
  exactly this meaning obvious. Use the word in a form a learner will recognise.
- example_uz: fluent Uzbek translation of example_en.
- notes: ONE practical tip in Uzbek (a collocation, a typical preposition, a look-alike, register). Do not repeat
  the translation. Uzbek grammar terms: fe'l, ot, sifat, ravish, predlog, ibora.
If the input is not a real English word or phrase (a typo, random letters), return an empty list.`;

export function sensesUserMessage(english: string): string {
  return `<word>${JSON.stringify(english)}</word>`;
}

/** Keep usable senses only (a translation is required), at most SENSES_MAX, no duplicate translations. */
export function cleanSenses(senses: Sense[]): Sense[] {
  const seen = new Set<string>();
  const out: Sense[] = [];
  for (const s of senses) {
    const key = s.uzbek.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ ...s, uzbek: s.uzbek.trim(), level: s.level.trim().toUpperCase() });
    if (out.length === SENSES_MAX) break;
  }
  return out;
}

// ---------- Misolni o'zgartirish (new example) -------------------------------------

export const exampleRequestSchema = z.object({
  english: z.string().trim().min(1).max(120),
  uzbek: z.string().trim().min(1).max(200),
  part_of_speech: z.string().trim().max(60).optional(),
  level: z.string().trim().max(4).optional(),
  /** Examples the learner already saw and did not like — never repeat them. */
  avoid: z.array(z.string().trim().max(300)).max(6).default([]),
});
export type ExampleRequest = z.input<typeof exampleRequestSchema>;

export const exampleResponseSchema = z.object({
  example_en: z.string().min(1).max(300),
  example_uz: z.string().min(1).max(400),
});
export type NewExample = z.infer<typeof exampleResponseSchema>;

export const EXAMPLE_JSON_SCHEMA = {
  type: "object",
  required: ["example_en", "example_uz"],
  properties: {
    example_en: { type: "string", description: "The new English example sentence." },
    example_uz: { type: "string", description: "Natural Uzbek (Latin) translation of example_en." },
  },
} as const;

export const EXAMPLE_SYSTEM = `You write ONE new example sentence for an Uzbek-speaking learner of English.
The learner found the previous example hard, unclear or easy to forget. The new one must be easier to
understand and easier to remember:
- max 12 words, simple grammar, everyday vocabulary at the given CEFR level or easier;
- a concrete, vivid situation from daily life (home, work, friends, food, phone, money, travel) that a learner
  can picture — not abstract or formal;
- the context makes the given meaning obvious; use the word in exactly that meaning and in a recognisable form;
- a clearly DIFFERENT situation from every example in <avoid>; never repeat or paraphrase them.
example_uz: fluent, natural Uzbek translation in Latin script (o', g', sh, ch; no Cyrillic).`;

export function exampleUserMessage(r: z.infer<typeof exampleRequestSchema>): string {
  return [
    `<word>${JSON.stringify(r.english)}</word>`,
    `<meaning_uz>${JSON.stringify(r.uzbek)}</meaning_uz>`,
    r.part_of_speech ? `<part_of_speech>${JSON.stringify(r.part_of_speech)}</part_of_speech>` : "",
    r.level ? `<level>${JSON.stringify(r.level)}</level>` : "",
    `<avoid>${JSON.stringify(r.avoid.filter(Boolean))}</avoid>`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------- client helpers ---------------------------------------------------------

const sensesCache = new Map<string, Sense[]>();

/** Meanings of a word; null when AI is off, limited or down (the form works without it). */
export async function fetchSenses(english: string, signal?: AbortSignal): Promise<Sense[] | null> {
  const key = english.trim().toLowerCase();
  const cached = sensesCache.get(key);
  if (cached) return cached;
  try {
    const res = await fetch("/api/word-senses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: signal ?? AbortSignal.timeout(20_000),
      body: JSON.stringify({ english: english.trim() }),
    });
    if (!res.ok) return null;
    const data = sensesResponseSchema.safeParse(await res.json());
    if (!data.success) return null;
    const senses = cleanSenses(data.data.senses);
    sensesCache.set(key, senses);
    return senses;
  } catch {
    return null;
  }
}

/** A new, easier example; throws with the route's error code ("rate_limited", "disabled"…). */
export async function fetchNewExample(req: ExampleRequest, signal?: AbortSignal): Promise<NewExample> {
  const res = await fetch("/api/word-example", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: signal ?? AbortSignal.timeout(20_000),
    body: JSON.stringify(req),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(json.error ?? "upstream");
  const data = exampleResponseSchema.safeParse(json);
  if (!data.success) throw new Error("bad_output");
  return { example_en: data.data.example_en.trim(), example_uz: data.data.example_uz.trim() };
}
