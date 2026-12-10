"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CloudOff, Info, Loader2, Mic, Plus, RotateCcw, Sparkles, X } from "lucide-react";
import { EmptyState } from "@/components/common/empty-state";
import {
  ChoiceView,
  ClozeView,
  SentenceView,
  EncounterView,
  ListeningView,
  OrderView,
  RecallView,
  SpellingView,
} from "@/components/review/exercises";
import type { SpeechPrefs } from "@/components/review/shared";
import { SpeakingTask, WritingTask, type ProductionResult } from "@/components/production/production-task";
import { Button } from "@/components/ui/button";
import { ProgressRing } from "@/components/ui/progress-ring";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { CohortChipView } from "@/components/cohorts/cohort-map";
import type { AnswerWrite, LoadedSession } from "@/lib/session/api";
import { loadSessionOfflineFirst, NoOfflineSessionError } from "@/lib/offline/session-cache";
import { enqueue, flushOutbox, onOutboxChange } from "@/lib/offline/outbox";
import {
  accuracy,
  answerCard,
  createSession,
  currentCard,
  isFinished,
  previewIntervals,
  recordProduction,
  remaining,
  type SessionState,
} from "@/lib/session/engine";
import { planExercise } from "@/lib/session/exercise";
import { fetchCorrections, saveProductions, type ProductionWrite } from "@/lib/production/api";
import { FixPractice } from "@/app/(app)/nutq/fix-practice";
import { productionPrompt } from "@/lib/production/contexts";
import { canSpeak, prefetchSpeech } from "@/lib/speech/tts";
import type { ReviewResult } from "@/lib/srs/types";
import { celebrate, feedback } from "@/lib/feedback/feedback";
import { uz } from "@/lib/i18n/uz";
import { cn } from "@/lib/utils";
import { relearnSummary, relearnWhen } from "@/lib/srs/relearn";
import { dayInTz } from "@/lib/srs/dates";

export function SessionClient({ aiEnabled, wordAi = false }: { aiEnabled: boolean; wordAi?: boolean }) {
  const session = useQuery({
    queryKey: ["session"],
    queryFn: () => loadSessionOfflineFirst(getSupabaseBrowserClient()),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
  });

  if (session.isPending) {
    return (
      <Centered>
        <Loader2 className="size-8 animate-spin text-primary" aria-hidden />
        <p className="text-muted-foreground" role="status">
          {uz.review.loading}
        </p>
      </Centered>
    );
  }

  if (session.isError) {
    const noOffline = session.error instanceof NoOfflineSessionError;
    return (
      <Centered>
        <EmptyState
          icon={AlertTriangle}
          title={noOffline ? uz.offline.noSessionTitle : uz.common.errorTitle}
          description={noOffline ? uz.offline.noSessionBody : uz.common.errorBody}
          action={<Button onClick={() => session.refetch()}>{uz.common.retry}</Button>}
          className="w-full"
        />
      </Centered>
    );
  }

  if (session.data.cards.length === 0) {
    return (
      <Centered>
        <EmptyState
          icon={Sparkles}
          title={uz.review.emptyTitle}
          description={uz.review.emptyBody}
          className="w-full"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href="/bugun">{uz.review.backToday}</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/qoshish">
                  <Plus aria-hidden />
                  {uz.review.addWords}
                </Link>
              </Button>
            </div>
          }
        />
      </Centered>
    );
  }

  // A fresh Session (and fresh state) for every load.
  return (
    <>
      {session.data.offline ? (
        <p
          role="status"
          className="mx-auto mt-2 flex max-w-md items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground"
        >
          <CloudOff className="size-3.5 shrink-0" aria-hidden />
          {uz.offline.cachedSession}
        </p>
      ) : null}
      <Session
        key={session.dataUpdatedAt}
        data={session.data}
        aiEnabled={aiEnabled}
        wordAi={wordAi}
        onRestart={() => session.refetch()}
      />
    </>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-5 py-10">
      {children}
    </main>
  );
}

/**
 * Answers go to the offline outbox (IndexedDB) first, then to Supabase in
 * order — nothing is lost if the network or the tab goes away.
 */
function useAnswerWriter() {
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(false);

  const flush = useCallback(async () => {
    setFailed(false);
    const ok = await flushOutbox(getSupabaseBrowserClient());
    setFailed(!ok);
  }, []);

  const push = useCallback(
    (w: AnswerWrite) => {
      void enqueue(w).then(flush);
    },
    [flush],
  );

  useEffect(() => {
    const off = onOutboxChange(setPending);
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    return () => {
      off();
      window.removeEventListener("online", onOnline);
    };
  }, [flush]);

  return { push, pending, failed, retry: flush };
}

function Session({
  data,
  aiEnabled,
  wordAi,
  onRestart,
}: {
  data: LoadedSession;
  aiEnabled: boolean;
  wordAi: boolean;
  onRestart: () => void;
}) {
  const { config } = data;
  const [state, setState] = useState<SessionState>(() => createSession(data.cards, data.load));
  const [startedAt] = useState(() => Date.now());
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  // Last stage of the daily session: say yesterday's corrected sentences aloud.
  const [fixing, setFixing] = useState(false);
  const qc = useQueryClient();
  const saveFixes = useCallback(
    (rows: ProductionWrite[]) => {
      void saveProductions(getSupabaseBrowserClient(), rows)
        .then(() => qc.invalidateQueries({ queryKey: ["speaking-corrections"] }))
        .catch(() => undefined);
    },
    [qc],
  );
  const shownAt = useRef(0);
  const writer = useAnswerWriter();

  const speech: SpeechPrefs = useMemo(() => ({ rate: config.ttsRate, voice: config.ttsVoice }), [config]);
  const ctx = useMemo(() => ({ settings: config.settings, today: config.today }), [config]);
  const env = useMemo(
    () => ({
      pool: data.pool,
      canSpeak: canSpeak(),
      random: Math.random,
      gateSteps: config.settings.productionGateSteps,
      ladderLength: config.settings.ladder.length,
    }),
    [data.pool, config.settings],
  );

  const sc = currentCard(state);
  // One exercise per position: re-planning on every render would reshuffle options.
  const exercise = useMemo(() => (sc ? planExercise(sc, env) : null), [state.position, env]); // eslint-disable-line react-hooks/exhaustive-deps
  const intervals = useMemo(() => (sc ? previewIntervals(sc, { ...ctx, now: new Date() }) : null), [sc, ctx]);

  useEffect(() => {
    shownAt.current = performance.now();
  }, [state.position]);

  // Devices on server speech: fetch audio for this and the next few cards ahead of time.
  useEffect(() => {
    const ids = state.order.slice(state.position, state.position + 4);
    const texts = ids.flatMap((id) => {
      const item = state.byId[id]?.item;
      return item ? [item.english, ...(item.example_en ? [item.example_en] : [])] : [];
    });
    prefetchSpeech([...new Set(texts)]);
  }, [state.position]); // eslint-disable-line react-hooks/exhaustive-deps

  const onAnswer = useCallback(
    (result: ReviewResult | null, responseText?: string, production?: ProductionWrite | null) => {
      if (!exercise || !sc) return;
      const now = new Date();
      // A passed production counts towards the gate before the card is graded.
      const base = production?.passed ? recordProduction(state, sc.item.id, production.mode) : state;
      const r = answerCard(base, result, { ...ctx, now });
      // O'z gapi from the first encounter: kept on the item for the rest of this session too.
      const own = exercise.kind === "encounter" && responseText?.trim() ? responseText.trim() : null;
      if (own) {
        for (const [id, c] of Object.entries(r.state.byId)) {
          if (c.item.id === sc.item.id) r.state.byId[id] = { ...c, item: { ...c.item, own_sentence: own } };
        }
      }
      setState(r.state);
      if (isFinished(r.state)) setFinishedAt(now.getTime());
      writer.push({
        clientId: crypto.randomUUID(),
        reviewedAt: now.toISOString(),
        method: exercise.method,
        result,
        responseText: responseText ?? null,
        responseMs: Math.round(performance.now() - shownAt.current),
        outcome: r.outcome,
        siblingPatch: r.siblingPatch,
        production: production ?? null,
        ownSentence: own ? { itemId: sc.item.id, text: own } : null,
      });
    },
    [state, sc, ctx, exercise, writer],
  );

  // Writing / speaking stage: passed → Good (and counts for the gate); skipped → Hard.
  const onProduction = useCallback(
    (res: ProductionResult) => {
      if (!sc || !exercise || (exercise.kind !== "write" && exercise.kind !== "speak")) return;
      const mode = exercise.kind === "write" ? "written" : "spoken";
      onAnswer(res.passed ? "good" : "hard", res.text, {
        clientId: crypto.randomUUID(),
        itemId: sc.item.id,
        cardId: sc.card.id,
        mode,
        exercise: "sentence",
        context: exercise.contextId,
        prompt: productionPrompt(sc.item.english, exercise.contextId, mode),
        text: res.text,
        passed: res.passed,
        durationMs: res.durationMs,
        aiFeedback: res.feedback,
      });
    },
    [sc, exercise, onAnswer],
  );

  const total = state.order.length;
  const progress = total ? state.position / total : 1;

  return (
    <>
      <header className="sticky top-0 z-10 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          <Link
            href="/bugun"
            aria-label={uz.review.close}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground outline-none hover:bg-sunken hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <X className="size-6" aria-hidden />
          </Link>
          <div
            className="h-2.5 flex-1 overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-label={uz.today.progressLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <div
              className="h-full rounded-full bg-highlight transition-[width] duration-500 ease-(--ease-out-soft)"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <span className="w-20 shrink-0 text-right text-sm font-semibold text-muted-foreground tabular-nums">
            {uz.review.left(remaining(state))}
          </span>
        </div>
        <SaveStatus pending={writer.pending} failed={writer.failed} onRetry={writer.retry} />
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-5 pt-4 pb-10">
        {fixing ? (
          <div className="animate-rise flex flex-1 flex-col gap-5">
            <FixPractice speech={speech} onSave={saveFixes} />
            <Button asChild variant="outline" size="lg">
              <Link href="/bugun">{uz.review.backToday}</Link>
            </Button>
          </div>
        ) : isFinished(state) || !sc || !exercise ? (
          <Summary
            onFix={() => setFixing(true)}
            state={state}
            minutes={Math.max(1, Math.round(((finishedAt ?? startedAt) - startedAt) / 60_000))}
            dueRemaining={data.dueRemaining}
            backlog={data.backlog?.active ?? false}
            onRestart={onRestart}
            saving={writer.pending > 0}
            today={config.today}
            timezone={config.settings.timezone}
          />
        ) : (
          <div key={state.position} className="animate-rise flex flex-1 flex-col gap-5">
            <div className="flex flex-col items-center gap-2">
              {sc.relearn ? (
                <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {uz.review.relearnChip(sc.card.relearnStep ?? 1)}
                </span>
              ) : sc.cohort ? (
                <CohortChipView chip={sc.cohort} today={config.today} />
              ) : null}
              <p className="text-center text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                {uz.review.methods[exercise.method]}
              </p>
            </div>

            {exercise.kind === "write" || exercise.kind === "speak" ? (
              <p className="flex items-start gap-2 rounded-xl bg-highlight-soft px-4 py-3 text-sm text-highlight-foreground">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                {uz.review.productionPending}
              </p>
            ) : null}

            {exercise.kind === "write" ? (
              <WritingTask
                item={sc.item}
                contextId={exercise.contextId}
                aiEnabled={aiEnabled}
                onDone={onProduction}
              />
            ) : exercise.kind === "speak" ? (
              <SpeakingTask
                item={sc.item}
                contextId={exercise.contextId}
                aiEnabled={aiEnabled}
                onDone={onProduction}
              />
            ) : exercise.kind === "encounter" ? (
              <EncounterView
                item={sc.item}
                speech={speech}
                onAnswer={onAnswer}
                second={sc.secondDirection}
                aiEnabled={aiEnabled}
                onExampleChange={
                  wordAi
                    ? (ex) =>
                        setState((s) => {
                          // The new example is used by every card of the word for the rest of the session.
                          const byId = { ...s.byId };
                          for (const [id, c] of Object.entries(byId)) {
                            if (c.item.id === sc.item.id) byId[id] = { ...c, item: { ...c.item, ...ex } };
                          }
                          return { ...s, byId };
                        })
                    : undefined
                }
              />
            ) : exercise.kind === "choice" ? (
              <ChoiceView ex={exercise} speech={speech} onAnswer={onAnswer} />
            ) : exercise.kind === "recall" ? (
              <RecallView ex={exercise} speech={speech} intervals={intervals!} onAnswer={onAnswer} />
            ) : exercise.kind === "spelling" ? (
              <SpellingView ex={exercise} onAnswer={onAnswer} />
            ) : exercise.kind === "listening" ? (
              <ListeningView ex={exercise} speech={speech} onAnswer={onAnswer} />
            ) : exercise.kind === "cloze" ? (
              <ClozeView ex={exercise} onAnswer={onAnswer} />
            ) : exercise.kind === "sentence" ? (
              <SentenceView ex={exercise} speech={speech} onAnswer={onAnswer} />
            ) : (
              <OrderView ex={exercise} speech={speech} onAnswer={onAnswer} />
            )}

            <p className="mt-auto hidden pt-6 text-center text-xs text-muted-foreground md:block">
              {uz.review.keyboardHint}
            </p>
          </div>
        )}
      </main>
    </>
  );
}

function SaveStatus({ pending, failed, onRetry }: { pending: number; failed: boolean; onRetry: () => void }) {
  if (!pending) return null;
  return (
    <div
      role={failed ? "alert" : "status"}
      className={cn(
        "flex items-center justify-center gap-2 px-4 py-1.5 text-xs font-semibold",
        failed ? "bg-destructive-soft text-destructive" : "text-muted-foreground",
      )}
    >
      {failed ? (
        <CloudOff className="size-3.5" aria-hidden />
      ) : (
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
      )}
      {failed ? uz.review.saveFailed(pending) : uz.review.saving(pending)}
      {failed ? (
        <button type="button" onClick={onRetry} className="underline underline-offset-2">
          {uz.review.retry}
        </button>
      ) : null}
    </div>
  );
}

function Summary({
  onFix,
  state,
  minutes,
  dueRemaining,
  backlog,
  onRestart,
  saving,
  today,
  timezone,
}: {
  onFix: () => void;
  today: string;
  timezone: string;
  state: SessionState;
  minutes: number;
  dueRemaining: number;
  /** Qaytish rejimi: the remaining due words are planned for the next days. */
  backlog: boolean;
  onRestart: () => void;
  /** Answers still being written: reloading now would read stale cards. */
  saving: boolean;
}) {
  const acc = accuracy(state.stats);
  const t = uz.review;
  // Birinchi kun qaytishlari set in this session: tell when the words come back (once, on mount).
  const [later] = useState(() => {
    const now = new Date();
    const rows = Object.values(state.byId)
      .filter(
        (c) =>
          c.card.relearnStep != null &&
          c.card.relearnAt != null &&
          dayInTz(new Date(c.card.relearnAt), timezone) === today,
      )
      .map((c) => ({ item_id: c.item.id, relearn_at: c.card.relearnAt ?? null, due_date: c.card.dueDate }));
    const s = relearnSummary(rows, now, today);
    const words = s.ready + s.waiting;
    if (!words) return null;
    const next = s.nextAt ? relearnWhen(s.nextAt, now, timezone) : { minutes: 1, clock: "" };
    return t.relearnLater(words, uz.today.relearnWhen(next.minutes, next.clock));
  });
  // The session is done: a small celebration, once.
  useEffect(() => {
    feedback("complete");
    void celebrate("small");
  }, []);
  // Optional last stage; offline or on an error the session simply ends here.
  const fixes = useQuery({
    queryKey: ["speaking-corrections"],
    queryFn: () => fetchCorrections(getSupabaseBrowserClient()),
    retry: false,
  });
  const fixCount = fixes.data?.length ?? 0;
  return (
    <section className="animate-rise flex flex-1 flex-col items-center justify-center gap-6 py-6 text-center">
      <ProgressRing value={acc ?? 1} label={t.accuracy} size={144} stroke={12}>
        <span className="leading-none">
          <span className="block font-display text-4xl font-semibold tabular-nums">
            {acc === null ? "—" : `${Math.round(acc * 100)}%`}
          </span>
          <span className="mt-1 block text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            {t.accuracy}
          </span>
        </span>
      </ProgressRing>
      <div>
        <h1 className="font-display text-3xl font-semibold">{t.doneTitle}</h1>
        <p className="mt-2 text-muted-foreground">{t.doneBody(state.touched.length, minutes)}</p>
      </div>
      <dl className="grid w-full max-w-sm grid-cols-4 gap-2">
        {(["again", "hard", "good", "easy"] as const).map((r) => (
          <div key={r} className="rounded-xl border bg-card px-2 py-3 shadow-(--shadow-soft)">
            <dt className="text-[11px] font-semibold text-muted-foreground">{t.grades[r]}</dt>
            <dd className="font-display text-2xl font-semibold tabular-nums">{state.stats[r]}</dd>
          </div>
        ))}
      </dl>
      {later ? <p className="max-w-sm text-sm font-medium text-primary">{later}</p> : null}
      {dueRemaining > 0 ? (
        <p className="text-sm text-muted-foreground">
          {backlog ? uz.backlog.sessionMore(dueRemaining) : t.moreDue(dueRemaining)}
        </p>
      ) : null}
      <div className="flex w-full max-w-sm flex-col gap-2">
        {fixCount > 0 ? (
          <>
            <p className="text-sm text-muted-foreground">{t.fixStageBody(fixCount)}</p>
            <Button size="lg" onClick={onFix}>
              <Mic aria-hidden />
              {t.fixStage(fixCount)}
            </Button>
          </>
        ) : null}
        <Button asChild size="lg" variant={fixCount > 0 ? "outline" : "default"}>
          <Link href="/kun-yakuni">
            <Mic aria-hidden />
            {uz.recap.sessionLink}
          </Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/bugun">{t.backToday}</Link>
        </Button>
        <Button variant="outline" onClick={onRestart} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />}
          {t.again}
        </Button>
      </div>
    </section>
  );
}
