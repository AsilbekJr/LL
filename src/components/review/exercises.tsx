"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check, Loader2, RefreshCw, RotateCcw, X } from "lucide-react";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-controls";
import { contextSentences, gradeSentence, type SentenceGrade } from "@/lib/items/context-sentences";
import { checkProduction, MIN_PRODUCTION_WORDS } from "@/lib/text/usage";
import { FeedbackCard } from "@/components/production/production-task";
import { useAiFeedback } from "@/components/production/use-ai-feedback";
import type { AiFeedback } from "@/lib/production/feedback";
import { fetchNewExample, type NewExample } from "@/lib/items/word-ai";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Exercise, SessionItem } from "@/lib/session/exercise";
import type { ReviewResult } from "@/lib/srs/types";
import { feedback } from "@/lib/feedback/feedback";
import { uz } from "@/lib/i18n/uz";
import { cn } from "@/lib/utils";
import {
  ContinueButton,
  Prompt,
  SpeakButton,
  TypedAnswer,
  useEnter,
  type ExerciseProps,
  type SpeechPrefs,
} from "./shared";

type Of<K extends Exercise["kind"]> = Extract<Exercise, { kind: K }>;

// ---------- 1. Encounter -------------------------------------------------

export function EncounterView({
  item,
  speech,
  onAnswer,
  second,
  aiEnabled = false,
  onExampleChange,
}: ExerciseProps & {
  item: SessionItem;
  speech: SpeechPrefs;
  second?: boolean;
  aiEnabled?: boolean;
  /** Misolni o'zgartirish: set when AI can write a new example (the session keeps it for the word). */
  onExampleChange?: (ex: NewExample) => void;
}) {
  // O'z gapi: only on a word's very first meeting, and only once per word.
  const askOwn = !second && item.type !== "sentence" && !item.own_sentence?.trim();
  useEnter(() => onAnswer(null));
  return (
    <div className="flex flex-col gap-6">
      {second ? (
        <p className="rounded-xl bg-primary-soft px-4 py-3 text-sm font-medium text-primary-soft-foreground">
          {uz.review.secondDirection}
        </p>
      ) : null}
      <div className="bg-ruled rounded-2xl border bg-card px-5 py-8 text-center shadow-(--shadow-lift)">
        <Prompt lang="en">{item.english}</Prompt>
        {item.part_of_speech ? (
          <p className="mt-1 text-sm text-muted-foreground italic">{item.part_of_speech}</p>
        ) : null}
        <p className="mt-4 text-xl font-semibold text-primary" lang="uz">
          {item.uzbek}
        </p>
        {item.example_en ? (
          <div className="mx-auto mt-6 max-w-md rounded-xl bg-background/70 px-4 py-3 text-left">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {uz.review.example}
            </p>
            <p className="mt-1 italic" lang="en">
              {item.example_en}
            </p>
            {item.example_uz ? (
              <p className="mt-1 text-sm text-muted-foreground" lang="uz">
                {item.example_uz}
              </p>
            ) : null}
            {onExampleChange ? <ChangeExample item={item} onChange={onExampleChange} /> : null}
          </div>
        ) : onExampleChange ? (
          <div className="mx-auto mt-6 max-w-md">
            <ChangeExample item={item} onChange={onExampleChange} />
          </div>
        ) : null}
        <ContextList item={item} speech={speech} />
        {item.notes ? (
          <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">
            <span className="font-semibold">{uz.review.notes}:</span> {item.notes}
          </p>
        ) : null}
      </div>
      <SpeakButton text={item.english} prefs={speech} autoPlay />
      {askOwn ? (
        <OwnSentence
          term={item.english}
          uzbek={item.uzbek}
          aiEnabled={aiEnabled}
          onDone={(text) => onAnswer(null, text ?? undefined)}
        />
      ) : (
        <Button size="lg" className="w-full" autoFocus onClick={() => onAnswer(null)}>
          {uz.review.gotIt}
        </Button>
      )}
    </div>
  );
}

/**
 * Misolni o'zgartirish: the example is hard, unclear or forgettable — AI
 * writes a new one (never one already seen) and it is saved to the word.
 * Saving is best effort: offline the new example still serves this session.
 */
function ChangeExample({ item, onChange }: { item: SessionItem; onChange: (ex: NewExample) => void }) {
  const t = uz.examples;
  const [state, setState] = useState<"idle" | "busy" | "error" | "done">("idle");
  const [seen, setSeen] = useState<string[]>([]);
  async function change() {
    if (state === "busy") return;
    setState("busy");
    const avoid = [...seen, item.example_en ?? ""].filter(Boolean).slice(-6);
    try {
      const ex = await fetchNewExample({
        english: item.english,
        uzbek: item.uzbek,
        part_of_speech: item.part_of_speech ?? undefined,
        level: item.cefr_level ?? undefined,
        avoid,
      });
      setSeen(avoid);
      onChange(ex);
      setState("done");
      void getSupabaseBrowserClient()
        .from("items")
        .update({ example_en: ex.example_en, example_uz: ex.example_uz })
        .eq("id", item.id)
        .then(
          () => undefined,
          () => undefined,
        );
    } catch {
      setState("error");
    }
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-ml-2"
        onClick={() => void change()}
        disabled={state === "busy"}
      >
        {state === "busy" ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
        {state === "busy" ? t.changing : t.change}
      </Button>
      <span className="text-xs text-muted-foreground" aria-live="polite">
        {state === "error" ? t.failed : state === "done" ? t.changed : null}
      </span>
    </div>
  );
}

/**
 * O'z gapi: one sentence of the learner's own with the new word. Optional —
 * "O'tkazib yuborish" goes on without it. Saved only when the word is used
 * in a sentence of at least MIN_PRODUCTION_WORDS words.
 * With AI on, the sentence is checked first so a mistake is not practised
 * later: a clean sentence is saved at once; otherwise the learner picks the
 * corrected one, fixes it, or keeps their own. If the check fails (offline,
 * limit, timeout) the sentence is saved as written — AI never blocks.
 */
function OwnSentence({
  term,
  uzbek,
  aiEnabled,
  onDone,
}: {
  term: string;
  uzbek: string;
  aiEnabled: boolean;
  onDone: (text: string | null) => void;
}) {
  const t = uz.review;
  const [value, setValue] = useState("");
  const [review, setReview] = useState<AiFeedback | null>(null);
  const ai = useAiFeedback();
  const text = value.trim().replace(/\s+/g, " ");
  const check = checkProduction(value, term);
  const typed = value.trim().length > 0;
  const checking = ai.isPending;
  const corrected = review?.corrected.trim().replace(/\s+/g, " ") ?? "";
  const canUseCorrected = Boolean(corrected) && corrected !== text && checkProduction(corrected, term).passed;

  const finish = (sentence: string) => {
    feedback("success");
    onDone(sentence);
  };
  const save = () => {
    if (!check.passed || checking || review) return;
    if (!aiEnabled) return finish(text);
    ai.mutate(
      { text, english: term, uzbek, mode: "written", context: "daily" },
      {
        onSuccess: (fb) => {
          const clean = fb.errors.length === 0 && fb.word_used_correctly;
          if (clean) finish(text);
          else setReview(fb);
        },
        onError: () => finish(text),
      },
    );
  };

  if (review) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border bg-card px-4 py-4 shadow-(--shadow-soft)">
        <p className="text-sm" lang="en">
          <span className="text-muted-foreground">{uz.review.yourAnswer}</span> {text}
        </p>
        <FeedbackCard feedback={review} />
        {canUseCorrected ? (
          <Button size="lg" className="w-full" autoFocus onClick={() => finish(corrected)}>
            {t.ownSaveCorrected}
          </Button>
        ) : null}
        <Button variant="secondary" className="w-full" onClick={() => setReview(null)}>
          {t.ownRewrite}
        </Button>
        <Button variant="ghost" className="w-full" onClick={() => finish(text)}>
          {t.ownKeepMine}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card px-4 py-4 shadow-(--shadow-soft)">
      <div>
        <p className="text-sm font-semibold">{t.ownTitle}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{t.ownBody}</p>
      </div>
      <Textarea
        rows={2}
        lang="en"
        autoComplete="off"
        autoCapitalize="sentences"
        spellCheck={false}
        maxLength={500}
        placeholder={t.ownPlaceholder}
        value={value}
        readOnly={checking}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            save();
          }
        }}
      />
      {typed ? (
        <p
          role="status"
          className={cn("text-xs font-medium", check.passed ? "text-success" : "text-muted-foreground")}
        >
          {!check.used ? t.ownMissing : !check.longEnough ? t.ownShort(MIN_PRODUCTION_WORDS) : t.ownUsed}
        </p>
      ) : null}
      <Button size="lg" className="w-full" onClick={save} disabled={!check.passed || checking}>
        {checking ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {checking ? t.ownChecking : t.ownSave}
      </Button>
      <Button variant="ghost" className="w-full" onClick={() => onDone(null)}>
        {t.ownSkip}
      </Button>
    </div>
  );
}

/** Gap orqali yodlash: the word's sentences in different situations, met on the first encounter. */
function ContextList({ item, speech }: { item: SessionItem; speech: SpeechPrefs }) {
  const sentences = contextSentences(item.context_sentences);
  if (!sentences.length) return null;
  return (
    <div className="mx-auto mt-4 max-w-md rounded-xl bg-background/70 px-4 py-3 text-left">
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {uz.review.contextTitle}
      </p>
      <ol className="mt-2 flex flex-col gap-3">
        {sentences.map((s) => (
          <li key={s.en}>
            <span className="inline-block rounded-md bg-sunken px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {s.situation}
            </span>
            <div className="mt-1 flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium" lang="en">
                  {s.en}
                </p>
                <p className="text-sm text-muted-foreground" lang="uz">
                  {s.uz}
                </p>
              </div>
              <SpeakButton text={s.en} prefs={speech} compact />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------- 2. Multiple choice ---------------------------------------------

export function ChoiceView({
  ex,
  speech,
  onAnswer,
}: ExerciseProps & { ex: Of<"choice">; speech: SpeechPrefs }) {
  const [picked, setPickedState] = useState<number | null>(null);
  const right = picked === ex.correct;
  const setPicked = (i: number) => {
    setPickedState(i);
    feedback(i === ex.correct ? "success" : "error");
  };
  const finish = () => onAnswer(right ? "good" : "again", ex.options[picked ?? 0]);
  useEnter(finish, picked !== null);

  // Number keys 1–4 pick an option.
  useEffect(() => {
    if (picked !== null) return;
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= ex.options.length) {
        setPickedState(n - 1);
        feedback(n - 1 === ex.correct ? "success" : "error");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, ex.options.length, ex.correct]);

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl border bg-card px-5 py-8 shadow-(--shadow-lift)">
        <Prompt lang={ex.promptLang}>{ex.prompt}</Prompt>
        {ex.promptLang === "en" ? (
          <div className="mt-4">
            <SpeakButton text={ex.prompt} prefs={speech} />
          </div>
        ) : null}
      </div>
      <ul className="grid gap-2 sm:grid-cols-2" role="list">
        {ex.options.map((opt, i) => {
          const state =
            picked === null ? "idle" : i === ex.correct ? "correct" : i === picked ? "wrong" : "dim";
          return (
            <li key={opt}>
              <button
                type="button"
                disabled={picked !== null}
                onClick={() => setPicked(i)}
                lang={ex.promptLang === "en" ? "uz" : "en"}
                className={cn(
                  "flex min-h-14 w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left text-base font-semibold shadow-(--shadow-soft) transition-colors outline-none",
                  "hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default",
                  state === "correct" && "border-success bg-success-soft text-success",
                  state === "wrong" && "border-destructive bg-destructive-soft text-destructive",
                  state === "dim" && "opacity-50",
                )}
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-sunken text-xs text-muted-foreground">
                  {state === "correct" ? (
                    <Check className="size-4" aria-hidden />
                  ) : state === "wrong" ? (
                    <X className="size-4" aria-hidden />
                  ) : (
                    i + 1
                  )}
                </span>
                <span className="min-w-0 flex-1">{opt}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {picked !== null ? (
        <>
          <p
            role="status"
            className={cn(
              "text-center font-semibold",
              right ? "animate-pop text-success" : "animate-shake text-destructive",
            )}
          >
            {right ? uz.review.correct : uz.review.wrong}
          </p>
          <ContinueButton onClick={finish} />
        </>
      ) : null}
    </div>
  );
}

// ---------- 3. Recall (flashcard, self-graded) --------------------------------

export function RecallView({
  ex,
  speech,
  intervals,
  onAnswer,
}: ExerciseProps & { ex: Of<"recall">; speech: SpeechPrefs; intervals: Record<ReviewResult, number> }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!shown && (e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        setShown(true);
      } else if (shown && ["1", "2", "3", "4"].includes(e.key)) {
        onAnswer((["again", "hard", "good", "easy"] as const)[Number(e.key) - 1]!);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, onAnswer]);

  const english = ex.promptLang === "en" ? ex.prompt : ex.answer;
  return (
    <div className="flex flex-col gap-6">
      <SwipeToGrade enabled={shown} onGrade={(r) => onAnswer(r)}>
        <div className="rounded-2xl border bg-card px-5 py-8 shadow-(--shadow-lift)">
          <Prompt lang={ex.promptLang}>{ex.prompt}</Prompt>
          <div
            className={cn(
              "mt-6 border-t border-dashed pt-6 transition-opacity",
              shown ? "opacity-100" : "pointer-events-none opacity-0",
            )}
            aria-hidden={!shown}
          >
            <Prompt lang={ex.promptLang === "en" ? "uz" : "en"} className="text-primary">
              {ex.answer}
            </Prompt>
            <div className="mt-4">
              {shown ? <SpeakButton text={english} prefs={speech} autoPlay={ex.promptLang === "uz"} /> : null}
            </div>
          </div>
        </div>
      </SwipeToGrade>

      {shown ? (
        <div>
          <p className="mb-2 text-center text-xs font-semibold text-muted-foreground">
            <span className="sm:hidden">{uz.review.swipeHint}</span>
            <span className="hidden sm:inline">{uz.review.gradeHint}</span>
          </p>
          <GradeButtons intervals={intervals} onGrade={(r) => onAnswer(r)} />
        </div>
      ) : (
        <Button size="lg" className="w-full" autoFocus onClick={() => setShown(true)}>
          {uz.review.show}
        </Button>
      )}
    </div>
  );
}

/**
 * Recall card you can swipe once the answer is shown: right = "Bilaman"
 * (good), left = "Qayta" (again). The grade buttons stay for precision
 * (hard / easy) and for keyboards.
 */
function SwipeToGrade({
  enabled,
  onGrade,
  children,
}: {
  enabled: boolean;
  onGrade: (r: ReviewResult) => void;
  children: ReactNode;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-240, 240], [-7, 7]);
  const goodOpacity = useTransform(x, [24, 110], [0, 1]);
  const againOpacity = useTransform(x, [-110, -24], [1, 0]);

  function fling(r: ReviewResult, to: number) {
    feedback(r === "again" ? "error" : "success");
    void animate(x, to, { duration: 0.18, ease: "easeIn" }).then(() => onGrade(r));
  }

  return (
    <motion.div
      className="relative touch-pan-y"
      style={{ x, rotate }}
      drag={enabled ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.9}
      onDragEnd={(_, info) => {
        if (info.offset.x > 110 || info.velocity.x > 700) fling("good", 520);
        else if (info.offset.x < -110 || info.velocity.x < -700) fling("again", -520);
      }}
    >
      {children}
      {enabled ? (
        <>
          <motion.span
            aria-hidden
            style={{ opacity: goodOpacity }}
            className="pointer-events-none absolute top-4 left-4 -rotate-6 rounded-lg border-2 border-success bg-success-soft px-3 py-1 text-sm font-bold text-success"
          >
            {uz.review.grades.good}
          </motion.span>
          <motion.span
            aria-hidden
            style={{ opacity: againOpacity }}
            className="pointer-events-none absolute top-4 right-4 rotate-6 rounded-lg border-2 border-destructive bg-destructive-soft px-3 py-1 text-sm font-bold text-destructive"
          >
            {uz.review.grades.again}
          </motion.span>
        </>
      ) : null}
    </motion.div>
  );
}

const GRADE_STYLE: Record<ReviewResult, string> = {
  again: "border-destructive/30 bg-destructive-soft text-destructive",
  hard: "border-warning/30 bg-warning-soft text-warning",
  good: "border-success/30 bg-success-soft text-success",
  easy: "border-primary/30 bg-primary-soft text-primary-soft-foreground",
};

export function GradeButtons({
  intervals,
  onGrade,
}: {
  intervals: Record<ReviewResult, number>;
  onGrade: (r: ReviewResult) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {(["again", "hard", "good", "easy"] as const).map((r, i) => (
        <button
          key={r}
          type="button"
          onClick={() => onGrade(r)}
          className={cn(
            "flex h-16 flex-col items-center justify-center rounded-xl border text-sm font-bold shadow-(--shadow-soft) transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-95",
            GRADE_STYLE[r],
          )}
          aria-keyshortcuts={String(i + 1)}
        >
          {uz.review.grades[r]}
          <span className="text-[11px] font-semibold opacity-80">{uz.review.interval(intervals[r])}</span>
        </button>
      ))}
    </div>
  );
}

// ---------- 4–6. Typed exercises ---------------------------------------------

export function SpellingView({ ex, onAnswer }: ExerciseProps & { ex: Of<"spelling"> }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl border bg-card px-5 py-8 shadow-(--shadow-lift)">
        <Prompt lang="uz">{ex.prompt}</Prompt>
      </div>
      <TypedAnswer expected={ex.answer} onAnswer={onAnswer} />
    </div>
  );
}

export function ListeningView({
  ex,
  speech,
  onAnswer,
}: ExerciseProps & { ex: Of<"listening">; speech: SpeechPrefs }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-center gap-4 rounded-2xl border bg-card px-5 py-8 shadow-(--shadow-lift)">
        <SpeakButton text={ex.say} prefs={speech} autoPlay />
        <p className="text-sm text-muted-foreground" lang="uz">
          {ex.hint}
        </p>
      </div>
      <TypedAnswer expected={ex.answer} onAnswer={onAnswer} />
    </div>
  );
}

export function ClozeView({ ex, onAnswer }: ExerciseProps & { ex: Of<"cloze"> }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-center text-sm text-muted-foreground" lang="uz">
        {ex.hint}
      </p>
      <TypedAnswer expected={ex.answer} before={ex.before} after={ex.after} onAnswer={onAnswer} />
    </div>
  );
}

// ---------- 6. Word order -------------------------------------------------------

export function OrderView({
  ex,
  speech,
  onAnswer,
}: ExerciseProps & { ex: Of<"order">; speech: SpeechPrefs }) {
  // Indices into ex.tokens, in the order the learner tapped them.
  const [picked, setPicked] = useState<number[]>([]);
  const built = picked.map((i) => ex.tokens[i]!);
  // Checked automatically once every token is placed; null while building.
  const checked = picked.length === ex.tokens.length ? built.join(" ") === ex.answer.join(" ") : null;

  const finish = () => onAnswer(checked ? "good" : "again", built.join(" "));
  useEnter(finish, checked !== null);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-center text-sm text-muted-foreground" lang="uz">
        {ex.hint}
      </p>
      <div
        lang="en"
        aria-live="polite"
        className={cn(
          "bg-ruled flex min-h-28 flex-wrap content-start gap-2 rounded-2xl border bg-card p-4 shadow-(--shadow-soft)",
          checked === true && "animate-pop border-success",
          checked === false && "animate-shake border-destructive",
        )}
      >
        {built.length === 0 ? (
          <span className="text-sm text-muted-foreground">{uz.review.orderHint}</span>
        ) : null}
        {picked.map((tokenIndex, pos) => (
          <button
            key={`${tokenIndex}-${pos}`}
            type="button"
            disabled={checked !== null}
            onClick={() => setPicked((p) => p.filter((_, k) => k !== pos))}
            className="h-10 rounded-lg border bg-primary-soft px-3 font-semibold text-primary-soft-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {ex.tokens[tokenIndex]}
          </button>
        ))}
      </div>

      <div lang="en" className="flex min-h-12 flex-wrap justify-center gap-2">
        {ex.tokens.map((tok, i) =>
          picked.includes(i) ? null : (
            <button
              key={i}
              type="button"
              onClick={() => {
                const next = [...picked, i];
                setPicked(next);
                if (next.length === ex.tokens.length) {
                  feedback(
                    next.map((k) => ex.tokens[k]).join(" ") === ex.answer.join(" ") ? "success" : "error",
                  );
                }
              }}
              className="h-11 rounded-lg border bg-card px-3.5 font-semibold shadow-(--shadow-soft) outline-none hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-95"
            >
              {tok}
            </button>
          ),
        )}
      </div>

      {checked === null ? (
        picked.length ? (
          <Button variant="ghost" onClick={() => setPicked([])}>
            <RotateCcw aria-hidden />
            {uz.review.orderReset}
          </Button>
        ) : null
      ) : (
        <>
          <div
            role="status"
            className={cn(
              "rounded-xl border px-4 py-3",
              checked
                ? "border-success/30 bg-success-soft text-success"
                : "border-destructive/30 bg-destructive-soft text-destructive",
            )}
          >
            <p className="font-semibold">{checked ? uz.review.correct : uz.review.wrong}</p>
            {!checked ? (
              <p className="mt-1 text-sm text-foreground" lang="en">
                <span className="text-muted-foreground">{uz.review.rightAnswer}</span> {ex.answer.join(" ")}
              </p>
            ) : null}
          </div>
          <SpeakButton text={ex.answer.join(" ")} prefs={speech} />
          <ContinueButton onClick={finish} />
        </>
      )}
    </div>
  );
}

// ---------- Gap orqali yodlash: context sentence UZ → EN -------------------------

export function SentenceView({
  ex,
  speech,
  onAnswer,
}: ExerciseProps & { ex: Of<"sentence">; speech: SpeechPrefs }) {
  const t = uz.review;
  const [value, setValue] = useState("");
  const [grade, setGrade] = useState<SentenceGrade | null>(null);
  /** "Bilmayman": the learner could not start; show the reference, grade again. */
  const [gaveUp, setGaveUp] = useState(false);
  const check = () => {
    if (!value.trim()) return;
    const g = gradeSentence(value, ex.reference, ex.term);
    setGrade(g);
    feedback(g.result === "again" ? "error" : "success");
  };
  const finish = (r: ReviewResult) => onAnswer(r, value);
  useEnter(() => (gaveUp ? finish("again") : grade && finish(grade.result)), grade !== null || gaveUp);

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border bg-card px-5 py-7 shadow-(--shadow-lift)">
        <span className="inline-block rounded-md bg-sunken px-2 py-0.5 text-xs font-semibold text-muted-foreground">
          {ex.situation}
        </span>
        <Prompt lang="uz" className="mt-3">
          {ex.prompt}
        </Prompt>
        <p className="mt-3 text-sm text-muted-foreground">{t.sentenceTask}</p>
      </div>

      <Textarea
        rows={3}
        lang="en"
        autoFocus
        autoComplete="off"
        autoCapitalize="sentences"
        spellCheck={false}
        placeholder={t.sentencePlaceholder}
        value={value}
        disabled={grade !== null || gaveUp}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !grade && !gaveUp) {
            e.preventDefault();
            if (value.trim()) check();
            else setGaveUp(true);
          }
        }}
      />

      {gaveUp ? (
        <>
          <div
            role="status"
            className="animate-rise rounded-xl border border-warning/30 bg-warning-soft px-4 py-3"
          >
            <p className="text-sm font-semibold text-warning">{t.sentenceGaveUp}</p>
            <p className="mt-2 text-base text-foreground" lang="en">
              <span className="text-muted-foreground">{t.sentenceReference}:</span>{" "}
              <span className="font-semibold">{ex.reference}</span>
            </p>
          </div>
          <SpeakButton text={ex.reference} prefs={speech} autoPlay />
          <ContinueButton onClick={() => finish("again")} />
        </>
      ) : !grade ? (
        <>
          <Button size="lg" className="w-full" onClick={check} disabled={!value.trim()}>
            {t.check}
          </Button>
          <Button variant="secondary" size="lg" className="w-full" onClick={() => setGaveUp(true)}>
            {t.sentenceDontKnow}
          </Button>
        </>
      ) : (
        <>
          <div
            role="status"
            className={cn(
              "rounded-xl border px-4 py-3",
              grade.result === "again" ? "animate-shake" : "animate-pop",
              grade.result === "good"
                ? "border-success/30 bg-success-soft text-success"
                : grade.result === "hard"
                  ? "border-warning/30 bg-warning-soft text-warning"
                  : "border-destructive/30 bg-destructive-soft text-destructive",
            )}
          >
            <p className="font-semibold">
              {!grade.used
                ? t.sentenceWordMissing
                : grade.result === "good"
                  ? t.sentenceGood
                  : grade.result === "hard"
                    ? t.sentenceClose
                    : t.sentenceFar}
            </p>
            <p className="mt-0.5 text-xs opacity-80">
              {t.sentenceSimilarity(Math.round(grade.similarity * 100))}
            </p>
            <p className="mt-2 text-sm text-foreground" lang="en">
              <span className="text-muted-foreground">{t.sentenceReference}:</span>{" "}
              <span className="font-semibold">{ex.reference}</span>
            </p>
          </div>
          <SpeakButton text={ex.reference} prefs={speech} autoPlay />
          <ContinueButton onClick={() => finish(grade.result)} />
          {grade.result !== "good" && grade.used ? (
            <Button variant="ghost" onClick={() => finish("good")} title={t.sentenceMeaningOkHint}>
              <Check aria-hidden />
              {t.sentenceMeaningOk}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
