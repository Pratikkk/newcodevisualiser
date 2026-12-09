// Learning & engagement: XP, levels, achievements, daily streaks and the
// daily challenge. All state is persisted in localStorage so progress survives
// refreshes. Pure functions here — toasts are fired by the page on unlock.

export interface LearningStats {
  visualizations: number;
  completedRuns: number;
  quizzes: number;
  quizPerfects: number;
  predictions: number;
  bestPredStreak: number;
  languages: string[];
  breakpoints: number;
  shares: number;
  dailyCompleted: string[]; // ISO dates on which the daily challenge was finished
  sqlChallenges: string[]; // ids of completed SQL query challenges
  srsReviews: number; // spaced-repetition reviews completed
  bugHuntSolved: string[]; // ids of perfectly solved bug hunts
}

export interface LearningState {
  xp: number;
  streakDays: number;
  lastActiveDate: string; // ISO date of the most recent activity
  achievements: Record<string, string>; // achievement id -> ISO date unlocked
  stats: LearningStats;
}

export const EMPTY_LEARNING: LearningState = {
  xp: 0,
  streakDays: 0,
  lastActiveDate: "",
  achievements: {},
  stats: {
    visualizations: 0,
    completedRuns: 0,
    quizzes: 0,
    quizPerfects: 0,
    predictions: 0,
    bestPredStreak: 0,
    languages: [],
    breakpoints: 0,
    shares: 0,
    dailyCompleted: [],
    sqlChallenges: [],
    srsReviews: 0,
    bugHuntSolved: [],
  },
};

// ---------------------------------------------------------------------------
// XP events
// ---------------------------------------------------------------------------

export type XpEvent =
  | { type: "visualize"; language: string }
  | { type: "complete-run" }
  | { type: "predict"; correct: boolean; streak: number } // streak AFTER the resolve
  | { type: "quiz"; correct: number; total: number }
  | { type: "breakpoint" }
  | { type: "share" }
  | { type: "daily-challenge" }
  | { type: "sql-challenge"; id: string }
  | { type: "srs-review"; correct: number; total: number }
  | { type: "bug-hunt"; id: string; found: number; total: number; xp: number };

const STREAK_5_BONUS = 20;
const QUIZ_PERFECT_BONUS = 15;
const SRS_PERFECT_BONUS = 10;

// ---------------------------------------------------------------------------
// Levels — cumulative XP needed for level n is 50 * n * (n-1), so the gap to
// the next level is 100 * currentLevel (L2 @ 100, L3 @ 300, L4 @ 600, ...).
// ---------------------------------------------------------------------------

const LEVEL_TITLES = [
  "Rookie",
  "Tracer",
  "Stepper",
  "Looper",
  "Debugger",
  "Flow Rider",
  "Algorithm Ace",
  "Code Whisperer",
];

export interface LevelInfo {
  level: number;
  title: string;
  into: number; // xp earned within the current level
  need: number; // xp required to complete the current level
}

export function levelForXp(xp: number): LevelInfo {
  // 50 * n * (n-1) <= xp  =>  n = floor((1 + sqrt(1 + xp/12.5)) / 2)
  const level = Math.max(
    1,
    Math.floor((1 + Math.sqrt(1 + xp / 12.5)) / 2),
  );
  const into = xp - 50 * level * (level - 1);
  const need = 100 * level;
  return {
    level,
    title: LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)],
    into,
    need,
  };
}

// ---------------------------------------------------------------------------
// Achievements — evaluated against the post-event state
// ---------------------------------------------------------------------------

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string; // lucide icon key, mapped in ProgressPanel
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: "first-viz", title: "First Steps", description: "Visualize your first program", icon: "footprints" },
  { id: "end-to-end", title: "End to End", description: "Step through a run to its final step", icon: "flag" },
  { id: "on-fire", title: "On Fire", description: "Reach a 5-prediction streak", icon: "flame" },
  { id: "flawless", title: "Flawless", description: "Score 100% on a quiz", icon: "gem" },
  { id: "quiz-whiz", title: "Quiz Whiz", description: "Complete 3 quizzes", icon: "clipboard-check" },
  { id: "polyglot", title: "Polyglot", description: "Visualize programs in 4 different languages", icon: "languages" },
  { id: "data-wrangler", title: "Data Wrangler", description: "Run a SQL program", icon: "database" },
  { id: "trap-setter", title: "Trap Setter", description: "Set your first breakpoint", icon: "octagon" },
  { id: "hooked", title: "Hooked", description: "Come back 3 days in a row", icon: "calendar-check" },
  { id: "ten-programs", title: "Ten Programs", description: "Visualize 10 programs", icon: "layers" },
  { id: "challenge-accepted", title: "Challenge Accepted", description: "Complete a daily challenge", icon: "target" },
  { id: "sql-sensei", title: "SQL Sensei", description: "Complete 3 SQL query challenges", icon: "medal" },
  { id: "spaced-learner", title: "Spaced Learner", description: "Complete 10 spaced-repetition reviews", icon: "brain" },
  { id: "bug-hunter", title: "Bug Hunter", description: "Perfectly solve 3 bug hunts", icon: "bug" },
  { id: "dedicated", title: "Dedicated", description: "Reach 1000 XP", icon: "trophy" },
];

function evaluateAchievements(s: LearningState): string[] {
  const unlocked: string[] = [];
  const has = (id: string) => s.achievements[id] !== undefined;
  const check = (id: string, cond: boolean) => {
    if (cond && !has(id)) unlocked.push(id);
  };
  check("first-viz", s.stats.visualizations >= 1);
  check("end-to-end", s.stats.completedRuns >= 1);
  check("on-fire", s.stats.bestPredStreak >= 5);
  check("flawless", s.stats.quizPerfects >= 1);
  check("quiz-whiz", s.stats.quizzes >= 3);
  check("polyglot", s.stats.languages.length >= 4);
  check("data-wrangler", s.stats.languages.includes("sql"));
  check("trap-setter", s.stats.breakpoints >= 1);
  check("hooked", s.streakDays >= 3);
  check("ten-programs", s.stats.visualizations >= 10);
  check("challenge-accepted", s.stats.dailyCompleted.length >= 1);
  check("sql-sensei", (s.stats.sqlChallenges ?? []).length >= 3);
  check("spaced-learner", s.stats.srsReviews >= 10);
  check("bug-hunter", (s.stats.bugHuntSolved ?? []).length >= 3);
  check("dedicated", s.xp >= 1000);
  return unlocked;
}

// ---------------------------------------------------------------------------
// Event application
// ---------------------------------------------------------------------------

export function todayISO(): string {
  const d = new Date();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function isYesterday(iso: string): boolean {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return iso === `${d.getFullYear()}-${m}-${day}`;
}

export interface AwardResult {
  state: LearningState;
  gainedXp: number;
  unlockedAchievements: Achievement[];
  leveledUpTo: number | null;
}

/** Apply XP events to the learning state. Pure: returns a new state. */
export function applyEvents(state: LearningState, events: XpEvent[]): AwardResult {
  if (events.length === 0) {
    return { state, gainedXp: 0, unlockedAchievements: [], leveledUpTo: null };
  }
  const s: LearningState = {
    ...state,
    achievements: { ...state.achievements },
    stats: {
      ...state.stats,
      languages: [...state.stats.languages],
      dailyCompleted: [...state.stats.dailyCompleted],
      sqlChallenges: [...(state.stats.sqlChallenges ?? [])],
      bugHuntSolved: [...(state.stats.bugHuntSolved ?? [])],
    },
  };
  const beforeLevel = levelForXp(s.xp).level;
  let gained = 0;

  // any activity keeps the daily streak alive
  const today = todayISO();
  if (s.lastActiveDate !== today) {
    s.streakDays = isYesterday(s.lastActiveDate) ? s.streakDays + 1 : 1;
    s.lastActiveDate = today;
  }

  for (const ev of events) {
    switch (ev.type) {
      case "visualize": {
        s.stats.visualizations += 1;
        gained += 10;
        if (!s.stats.languages.includes(ev.language)) {
          s.stats.languages.push(ev.language);
          gained += 10; // first time using a language
        }
        break;
      }
      case "complete-run": {
        s.stats.completedRuns += 1;
        gained += 15;
        break;
      }
      case "predict": {
        if (ev.correct) {
          s.stats.predictions += 1;
          gained += 3;
          if (ev.streak === 5) gained += STREAK_5_BONUS;
        }
        s.stats.bestPredStreak = Math.max(s.stats.bestPredStreak, ev.streak);
        break;
      }
      case "quiz": {
        s.stats.quizzes += 1;
        gained += 10 + ev.correct * 2;
        if (ev.total > 0 && ev.correct === ev.total) {
          s.stats.quizPerfects += 1;
          gained += QUIZ_PERFECT_BONUS;
        }
        break;
      }
      case "breakpoint": {
        s.stats.breakpoints += 1;
        gained += 5;
        break;
      }
      case "share": {
        s.stats.shares += 1;
        gained += 5;
        break;
      }
      case "daily-challenge": {
        if (!s.stats.dailyCompleted.includes(today)) {
          s.stats.dailyCompleted.push(today);
          gained += 30;
        }
        break;
      }
      case "sql-challenge": {
        s.stats.sqlChallenges ??= [];
        if (!s.stats.sqlChallenges.includes(ev.id)) {
          s.stats.sqlChallenges.push(ev.id);
          gained += 25;
        }
        break;
      }
      case "srs-review": {
        s.stats.srsReviews += ev.total;
        gained += ev.correct * 2;
        if (ev.total > 0 && ev.correct === ev.total) {
          gained += SRS_PERFECT_BONUS;
        }
        break;
      }
      case "bug-hunt": {
        s.stats.bugHuntSolved ??= [];
        if (!s.stats.bugHuntSolved.includes(ev.id)) {
          s.stats.bugHuntSolved.push(ev.id);
          gained += Math.max(0, ev.xp); // difficulty-scaled, computed by huntXp
        }
        break;
      }
    }
  }

  s.xp += gained;
  const afterLevel = levelForXp(s.xp).level;

  const unlockedIds = evaluateAchievements(s);
  for (const id of unlockedIds) s.achievements[id] = today;
  const unlockedAchievements = unlockedIds
    .map((id) => ACHIEVEMENTS.find((a) => a.id === id))
    .filter((a): a is Achievement => a !== undefined);

  return {
    state: s,
    gainedXp: gained,
    unlockedAchievements,
    leveledUpTo: afterLevel > beforeLevel ? afterLevel : null,
  };
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

const KEY = "cv-learning";

export function loadLearning(): LearningState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY_LEARNING;
    const parsed = JSON.parse(raw) as Partial<LearningState>;
    return {
      ...EMPTY_LEARNING,
      ...parsed,
      stats: { ...EMPTY_LEARNING.stats, ...(parsed.stats ?? {}) },
      achievements: parsed.achievements ?? {},
    };
  } catch {
    return EMPTY_LEARNING;
  }
}

export function saveLearning(state: LearningState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // storage may be unavailable (private mode)
  }
}

// ---------------------------------------------------------------------------
// Daily challenge — deterministic pick from the sample library, rotating
// each calendar day
// ---------------------------------------------------------------------------

export interface DailyChallenge {
  sampleId: string;
  title: string;
  language: string;
  code: string;
}

export function getDailyChallenge(samples: DailyChallenge[]): DailyChallenge {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now.getTime() - start.getTime()) / 86400000);
  return samples[dayOfYear % samples.length];
}
