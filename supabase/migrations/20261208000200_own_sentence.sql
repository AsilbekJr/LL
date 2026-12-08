-- =====================================================================
-- O'z gapi: on the first encounter the learner may write one sentence of
-- their own with the new word (optional, "O'tkazib yuborish" skips it).
-- It becomes the first source for cloze exercises — a sentence you made
-- yourself is remembered far better than a ready example.
-- Idempotent: safe to run again (e.g. from the SQL editor).
-- =====================================================================

alter table public.items
  add column if not exists own_sentence text
    check (own_sentence is null or char_length(own_sentence) between 1 and 500);
