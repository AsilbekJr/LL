"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, Lightbulb, Turtle, Volume2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkTyped, type TypedCheck } from "@/lib/text/answer";
import {
  gradeWithHints,
  hintForm,
  letterCount,
  maskAnswer,
  RETYPE_COUNT,
  REVEAL_STEP,
} from "@/lib/text/hints";
import { canAutoplay, canSpeak, isIOS, prefetchSpeech, preloadVoices, speak } from "@/lib/speech/tts";
import type { ReviewResult } from "@/lib/srs/types";
import { feedback } from "@/lib/feedback/feedback";
import { useIsClient } from "@/hooks/use-stored";
import { uz } from "@/lib/i18n/uz";
import { cn } from "@/lib/utils";

export interface ExerciseProps {
  onAnswer: (result: ReviewResult | null, responseText?: string) => void;
}

export interface SpeechPrefs {
  rate: number;
  voice: string | null;
}

/** Big prompt text in the right language (screen readers switch voice via lang). */
export function Prompt({
  children,
  lang,
  className,
}: {
  children: ReactNode;
  lang: "en" | "uz";
  className?: string;
}) {
  return (
    <p
      lang={lang}
      className={cn(
        "text-center font-display text-[clamp(1.75rem,6vw,2.75rem)] leading-tight font-semibold text-balance break-words",
        className,
      )}
    >
      {children}
    </p>
  );
}

export function SpeakButton({
  text,
  prefs,
  autoPlay,
  compact,
}: {
  text: string;
  prefs: SpeechPrefs;
  autoPlay?: boolean;
  /** One small icon button, no prefetch (for lists of sentences). */
  compact?: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const available = useIsClient() && canSpeak();

  async function play(slow = false) {
    setPlaying(true);
    setError(null);
    const r = await speak(text, { rate: prefs.rate * (slow ? 0.7 : 1), voice: prefs.voice });
    setPlaying(false);
    if (!r.ok) setError(r.error);
  }

  useEffect(() => {
    preloadVoices();
  }, []);

  useEffect(() => {
    if (!compact) prefetchSpeech([text]);
  }, [text, compact]);

  useEffect(() => {
    // A failed autoplay is expected (no tap yet); only taps report errors.
    if (autoPlay && available && canAutoplay()) void speak(text, { rate: prefs.rate, voice: prefs.voice });
  }, [autoPlay, available, text, prefs.rate, prefs.voice]);

  if (!available) return null;
  if (compact) {
    return (
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0"
        onClick={() => play()}
        aria-label={uz.review.listen}
        title={error ? `${uz.review.listen} (${error})` : uz.review.listen}
      >
        <Volume2 className={cn(playing && "animate-pulse", error && "text-destructive")} aria-hidden />
      </Button>
    );
  }
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex justify-center gap-2">
        <Button variant="secondary" onClick={() => play()} aria-label={uz.review.listen}>
          <Volume2 className={cn(playing && "animate-pulse")} aria-hidden />
          {uz.review.listen}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => play(true)}
          aria-label={uz.review.listenSlow}
          title={uz.review.listenSlow}
        >
          <Turtle aria-hidden />
        </Button>
      </div>
      {error ? (
        <p role="alert" className="max-w-sm text-center text-sm text-destructive">
          {error === "cloud-429"
            ? uz.review.ttsCloudBusy
            : error.startsWith("cloud")
              ? uz.review.ttsCloudFailed
              : isIOS()
                ? uz.review.ttsFailedIOS
                : uz.review.ttsFailedAndroid}{" "}
          <span className="text-muted-foreground">({error})</span>
        </p>
      ) : null}
    </div>
  );
}

/** Calls `fn` on Enter (outside text fields that handle their own Enter). */
export function useEnter(fn: () => void, enabled = true) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.isComposing) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
      e.preventDefault();
      ref.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

export function ContinueButton({ onClick, autoFocus = true }: { onClick: () => void; autoFocus?: boolean }) {
  return (
    <Button size="lg" className="w-full" onClick={onClick} autoFocus={autoFocus}>
      {uz.review.next}
    </Button>
  );
}

export function Verdict({
  check,
  expected,
  typed,
}: {
  check: TypedCheck["verdict"];
  expected: string;
  typed?: string;
}) {
  const t = uz.review;
  const tone = {
    correct: { icon: CheckCircle2, text: t.correct, cls: "border-success/30 bg-success-soft text-success" },
    typo: { icon: CircleAlert, text: t.typo, cls: "border-warning/30 bg-warning-soft text-warning" },
    wrong: {
      icon: XCircle,
      text: t.wrong,
      cls: "border-destructive/30 bg-destructive-soft text-destructive",
    },
  }[check];
  const Icon = tone.icon;
  return (
    <div role="status" className={cn("animate-rise rounded-xl border px-4 py-3", tone.cls)}>
      <p className="flex items-center gap-2 font-semibold">
        <Icon className="size-5" aria-hidden />
        {tone.text}
      </p>
      {check !== "correct" ? (
        <div className="mt-2 space-y-1 text-sm text-foreground">
          <p>
            <span className="text-muted-foreground">{t.rightAnswer}</span>{" "}
            <span className="font-semibold" lang="en">
              {expected}
            </span>
          </p>
          {typed ? (
            <p>
              <span className="text-muted-foreground">{t.yourAnswer}</span> <span lang="en">{typed}</span>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Text field + Check → verdict → Continue, with the yordam narvoni
 * (lib/text/hints.ts). The learner is never stuck on an empty field:
 * "Bilmayman" (or Enter on an empty field) shows the next hint, and a wrong
 * answer also moves one hint up instead of showing the answer at once.
 * Grade: no help → good (typo → hard), 1 hint → hard, 2+ hints → again.
 * Once the whole answer is shown the card is failed and the learner types it
 * RETYPE_COUNT times before going on. A strict "wrong" can be overridden
 * (e.g. a synonym).
 */
export function TypedAnswer({
  expected,
  onAnswer,
  before,
  after,
}: ExerciseProps & { expected: string; before?: string; after?: string }) {
  const t = uz.review;
  const [value, setValue] = useState("");
  const [hints, setHints] = useState(0);
  /** The last wrong attempt. */
  const [missed, setMissed] = useState<string | null>(null);
  const [result, setResult] = useState<{ check: TypedCheck; grade: ReviewResult } | null>(null);
  /** Correct retypes after the reveal; null = the answer is not revealed. */
  const [retype, setRetype] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inline = before !== undefined || after !== undefined;
  const revealed = retype !== null;
  const retypeDone = revealed && retype >= RETYPE_COUNT;
  const finished = result !== null || retypeDone;

  const focus = () => requestAnimationFrame(() => inputRef.current?.focus());

  function reveal() {
    setHints(REVEAL_STEP);
    setRetype(0);
    setValue("");
    feedback("error");
    focus();
  }

  function nextHint() {
    if (hints + 1 >= REVEAL_STEP) return reveal();
    setHints((h) => h + 1);
    focus();
  }

  function submit() {
    if (!value.trim()) {
      if (!revealed) nextHint();
      return;
    }
    const r = checkTyped(value, expected);
    if (revealed) {
      if (r.verdict === "wrong") {
        feedback("error");
      } else {
        setRetype((n) => (n ?? 0) + 1);
        setValue("");
        feedback("success");
        focus();
      }
      return;
    }
    if (r.verdict === "wrong") {
      setMissed(value);
      setValue("");
      if (hints + 1 >= REVEAL_STEP) return reveal();
      setHints((h) => h + 1);
      feedback("error");
      focus();
      return;
    }
    setResult({ check: r, grade: gradeWithHints(r.verdict, hints) });
    feedback("success");
  }

  function finish() {
    if (result) onAnswer(result.grade, value);
    else if (revealed) onAnswer("again", missed ?? "");
  }
  useEnter(finish, finished);

  const blank =
    result || revealed ? hintForm(expected) : value || (hints > 0 ? maskAnswer(expected, hints) : " ");

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (finished) finish();
          else submit();
        }}
        className="flex flex-col gap-4"
      >
        {inline ? (
          <p
            lang="en"
            className="rounded-2xl border bg-card px-5 py-6 text-center text-xl leading-relaxed shadow-(--shadow-soft)"
          >
            {before}
            <span className="mx-1 inline-block min-w-16 border-b-2 border-primary px-1 font-semibold text-primary">
              {blank}
            </span>
            {after}
          </p>
        ) : null}

        {hints > 0 && !revealed && !result ? (
          <div
            role="status"
            className="animate-rise rounded-xl border border-warning/30 bg-warning-soft px-4 py-3"
          >
            <p className="text-xs font-semibold text-warning">{t.hintLabel(hints, REVEAL_STEP - 1)}</p>
            {inline ? null : (
              <p lang="en" className="mt-1 text-center font-mono text-2xl tracking-wide text-foreground">
                {maskAnswer(expected, hints)}
              </p>
            )}
            <p className="mt-1 text-center text-xs text-muted-foreground">
              {t.letters(letterCount(expected))}
            </p>
            {missed ? (
              <p className="mt-2 text-sm text-foreground">
                {t.wrongTryHint} <span className="text-muted-foreground">{t.yourAnswer}</span>{" "}
                <span lang="en">{missed}</span>
              </p>
            ) : null}
          </div>
        ) : null}

        {revealed ? (
          <>
            <Verdict check="wrong" expected={hintForm(expected)} typed={missed ?? undefined} />
            <p role="status" className="text-center text-sm font-medium">
              {retypeDone ? t.retypeDone : t.retypeTask(retype, RETYPE_COUNT)}
            </p>
          </>
        ) : null}

        <Input
          ref={inputRef}
          autoFocus
          lang="en"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          value={value}
          readOnly={finished}
          onChange={(e) => setValue(e.target.value)}
          onPaste={revealed ? (e) => e.preventDefault() : undefined}
          placeholder={revealed ? hintForm(expected) : t.answerPlaceholder}
          aria-label={t.answerPlaceholder}
          className={cn(
            "h-14 text-center text-lg",
            result?.check.verdict === "correct" && "animate-pop border-success",
            result?.check.verdict === "typo" && "animate-pop border-warning",
            missed && !result && !revealed && "animate-shake border-destructive",
            revealed && "placeholder:text-muted-foreground/40",
          )}
        />

        {!finished ? (
          <Button type="submit" size="lg" disabled={!value.trim()}>
            {t.check}
          </Button>
        ) : null}
      </form>

      {!revealed && !result ? (
        <Button variant="secondary" size="lg" onClick={nextHint}>
          <Lightbulb aria-hidden />
          {hints === 0 ? t.dontKnow : hints + 1 >= REVEAL_STEP ? t.show : t.nextHint}
        </Button>
      ) : null}

      {result ? (
        <>
          <Verdict
            check={result.check.verdict}
            expected={expected}
            typed={result.check.verdict === "correct" ? undefined : value}
          />
          {hints > 0 ? (
            <p className="text-center text-sm text-muted-foreground">{t.withHints(hints)}</p>
          ) : null}
        </>
      ) : null}

      {finished ? <ContinueButton onClick={finish} /> : null}

      {revealed && !retypeDone ? (
        <Button variant="ghost" onClick={finish}>
          {t.skipRetype}
        </Button>
      ) : null}

      {missed && !result ? (
        <Button variant="ghost" onClick={() => onAnswer("good", missed)}>
          {t.overrideCorrect}
        </Button>
      ) : null}
    </div>
  );
}
