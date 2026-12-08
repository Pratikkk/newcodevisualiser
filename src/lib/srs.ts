// Spaced repetition (SM-2) for quiz questions. Every answered quiz question
// becomes a card scheduled by the SM-2 algorithm: correct answers grow the
// interval, wrong answers reset it. Cards live in localStorage so the review
// schedule survives refreshes. Pure functions — UI fires the persistence.

export interface SrsCard {
  /** stable id derived from the question text */
  id: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  /** easiness factor, SM-2 default 2.5, clamped to >= 1.3 */
  ease: number;
  /** current interval in days */
  intervalDays: number;
  /** consecutive successful reviews */
  reps: number;
  /** how many times the card was forgotten */
  lapses: number;
  /** ISO date (YYYY-MM-DD) when the card is next due */
  dueISO: string;
  /** ISO date of the most recent review */
  lastReviewedISO: string;
}

export type SrsStore = Record<string, SrsCard>;

// ---------------------------------------------------------------------------
// identity — stable hash of the question text so the same question regenerates
// to the same card
// ---------------------------------------------------------------------------

export function questionId(question: string): string {
  let h = 5381;
  for (let i = 0; i < question.length; i++) {
    h = ((h << 5) + h + question.charCodeAt(i)) | 0;
  }
  return `q${(h >>> 0).toString(36)}`;
}

// ---------------------------------------------------------------------------
// date helpers (local time, YYYY-MM-DD)
// ---------------------------------------------------------------------------

export function todayISO(): string {
  const d = new Date();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d + days);
  const mm = `${date.getMonth() + 1}`.padStart(2, "0");
  const dd = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

function diffDays(aISO: string, bISO: string): number {
  const [ay, am, ad] = aISO.split("-").map(Number);
  const [by, bm, bd] = bISO.split("-").map(Number);
  return Math.round(
    (new Date(ay, am - 1, ad).getTime() - new Date(by, bm - 1, bd).getTime()) /
      86400000,
  );
}

// ---------------------------------------------------------------------------
// SM-2 scheduling — binary grading mapped onto SM-2 quality:
//   correct -> quality 5 (ease up, interval grows)
//   wrong   -> quality 2 (ease down, relearn tomorrow)
// ---------------------------------------------------------------------------

const MIN_EASE = 1.3;
const DEFAULT_EASE = 2.5;
/** intervals >= this many days count as mastered */
export const MASTERED_INTERVAL = 21;

export interface SrsUpdate {
  card: SrsCard;
  /** true when the answer was correct */
  correct: boolean;
}

export function sm2(card: SrsCard, correct: boolean, today = todayISO()): SrsCard {
  const next: SrsCard = { ...card, lastReviewedISO: today };
  if (correct) {
    next.ease = Math.max(MIN_EASE, next.ease + 0.1);
    next.reps += 1;
    next.intervalDays =
      next.reps === 1 ? 1 : next.reps === 2 ? 6 : Math.round(next.intervalDays * next.ease);
  } else {
    next.ease = Math.max(MIN_EASE, next.ease - 0.32);
    next.reps = 0;
    next.intervalDays = 1;
    next.lapses += 1;
  }
  next.dueISO = addDaysISO(today, Math.max(1, next.intervalDays));
  return next;
}

/** Build a brand-new card from a quiz question, reviewed with `correct`. */
export function newCard(
  id: string,
  question: string,
  options: string[],
  answer: number,
  explanation: string,
  correct: boolean,
  today = todayISO(),
): SrsCard {
  return sm2(
    {
      id,
      question,
      options,
      answer,
      explanation,
      ease: DEFAULT_EASE,
      intervalDays: 0,
      reps: 0,
      lapses: 0,
      dueISO: today,
      lastReviewedISO: today,
    },
    correct,
    today,
  );
}

// ---------------------------------------------------------------------------
// store persistence
// ---------------------------------------------------------------------------

const KEY = "cv-srs";

export function loadSrs(): SrsStore {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    return JSON.parse(raw) as SrsStore;
  } catch {
    return {};
  }
}

export function saveSrs(store: SrsStore): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // storage may be unavailable (private mode)
  }
}

/** Record one review for a question; creates the card on first sight. */
export function recordReview(
  q: { question: string; options: string[]; answer: number; explanation: string },
  correct: boolean,
): SrsCard {
  const id = questionId(q.question);
  const store = loadSrs();
  const existing = store[id];
  const card = existing
    ? sm2(existing, correct)
    : newCard(id, q.question, q.options, q.answer, q.explanation, correct);
  store[id] = card;
  saveSrs(store);
  return card;
}

// ---------------------------------------------------------------------------
// queries
// ---------------------------------------------------------------------------

export interface ReviewStats {
  total: number;
  dueNow: number;
  mastered: number;
  learning: number;
  /** days until the next card is due (0 when cards are due now, -1 if no cards) */
  nextDueInDays: number;
}

export function reviewStats(store: SrsStore, today = todayISO()): ReviewStats {
  const cards = Object.values(store);
  let dueNow = 0;
  let mastered = 0;
  let nextDueInDays = -1;
  for (const c of cards) {
    if (c.intervalDays >= MASTERED_INTERVAL) mastered++;
    const diff = diffDays(c.dueISO, today);
    if (diff <= 0) {
      dueNow++;
    } else if (nextDueInDays === -1 || diff < nextDueInDays) {
      nextDueInDays = diff;
    }
  }
  return {
    total: cards.length,
    dueNow,
    mastered,
    learning: cards.length - mastered,
    nextDueInDays,
  };
}

export function dueCards(store: SrsStore, today = todayISO()): SrsCard[] {
  const due = Object.values(store).filter((c) => diffDays(c.dueISO, today) <= 0);
  // sort: most-lapsed first, so struggling cards get attention
  due.sort((a, b) => b.lapses - a.lapses || a.dueISO.localeCompare(b.dueISO));
  return due;
}

/** Human label for a card's schedule state. */
export function scheduleLabel(card: SrsCard, today = todayISO()): string {
  const diff = diffDays(card.dueISO, today);
  if (diff <= 0) return "due for review";
  if (diff === 1) return "next review tomorrow";
  return `next review in ${diff}d`;
}

/** Coarse mastery bucket for badges. */
export function masteryOf(card: SrsCard): "new" | "learning" | "mastered" {
  if (card.reps === 0) return "new";
  if (card.intervalDays >= MASTERED_INTERVAL) return "mastered";
  return "learning";
}
