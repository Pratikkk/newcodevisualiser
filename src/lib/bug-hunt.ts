// Bug Hunt mode: curated "spot the bug" challenges. Each challenge ships a
// buggy program (guaranteed to run in the local JS interpreter and produce
// WRONG but finite output) plus the exact lines that are broken. The user
// runs the program, watches the wrong behaviour in the visualization, and
// marks the lines they suspect here. Grading is pure and offline — no AI.

export type BugKind = "off-by-one" | "operator" | "assignment" | "logic" | "condition";

export interface HuntBug {
  /** 1-based line number in buggyCode that contains the bug */
  line: number;
  kind: BugKind;
  /** why this line is wrong, shown after grading or reveal */
  explanation: string;
  /** the corrected line, shown in the diff after reveal */
  fix: string;
}

export type HuntDifficulty = "easy" | "medium" | "hard";

export interface BugHuntChallenge {
  id: string;
  title: string;
  difficulty: HuntDifficulty;
  /** what the program is SUPPOSED to do */
  brief: string;
  /** a nudge without giving the line away */
  hint: string;
  buggyCode: string;
  bugs: HuntBug[];
}

export const BUG_HUNTS: BugHuntChallenge[] = [
  {
    id: "bh-fizzbuzz",
    title: "FizzBuzz ends early",
    difficulty: "easy",
    brief: "Print 1..15 with Fizz / Buzz / FizzBuzz substitutions. One number is missing from the output.",
    hint: "Count how many lines the console prints — one value at the end never appears.",
    buggyCode: `// FizzBuzz for 1..15
for (let i = 1; i < 15; i++) {
  if (i % 15 === 0) {
    console.log("FizzBuzz");
  } else if (i % 3 === 0) {
    console.log("Fizz");
  } else if (i % 5 === 0) {
    console.log("Buzz");
  } else {
    console.log(i);
  }
}`,
    bugs: [
      {
        line: 2,
        kind: "off-by-one",
        explanation: "`i < 15` stops before 15, so the final FizzBuzz never prints. The loop should run while `i <= 15`.",
        fix: "for (let i = 1; i <= 15; i++) {",
      },
    ],
  },
  {
    id: "bh-sum",
    title: "Sum loses its memory",
    difficulty: "easy",
    brief: "Sum the positive numbers of [3, 7, 2, -1, 9] and stop at the first negative. Expected output: sum: 12.",
    hint: "Watch the `sum` variable in the inspector — it keeps jumping back instead of growing.",
    buggyCode: `// Sum until the first negative number
let numbers = [3, 7, 2, -1, 9];
let sum = 0;
let i = 0;

while (i < numbers.length) {
  if (numbers[i] < 0) {
    break;
  }
  sum = numbers[i];
  i++;
}

console.log("sum: " + sum);`,
    bugs: [
      {
        line: 10,
        kind: "assignment",
        explanation: "`sum = numbers[i]` overwrites the running total on every iteration. It must accumulate: `sum += numbers[i]`.",
        fix: "  sum += numbers[i];",
      },
    ],
  },
  {
    id: "bh-average",
    title: "Suspicious average",
    difficulty: "easy",
    brief: "Average the scores [8, 6, 10, 7, 9]. Expected output: average: 8.",
    hint: "The total is computed correctly — check what it is divided by.",
    buggyCode: `// Average of the scores
let scores = [8, 6, 10, 7, 9];
let total = 0;

for (let i = 0; i < scores.length; i++) {
  total = total + scores[i];
}

let avg = total / (scores.length - 1);

console.log("average: " + avg);`,
    bugs: [
      {
        line: 9,
        kind: "off-by-one",
        explanation: "Dividing by `scores.length - 1` is wrong here — there are 5 scores, so divide by `scores.length` exactly.",
        fix: "let avg = total / scores.length;",
      },
    ],
  },
  {
    id: "bh-max",
    title: "Wrong index for the max",
    difficulty: "easy",
    brief: "Find the largest value in [7, 12, 3, 12, 9] and its position. Expected output: max 12 at index 1.",
    hint: "The list contains a tie — the comparison decides which one wins. Which one should win first?",
    buggyCode: `// Find the largest value and its first position
let nums = [7, 12, 3, 12, 9];
let max = nums[0];
let idx = 0;

for (let i = 1; i < nums.length; i++) {
  if (nums[i] >= max) {
    max = nums[i];
    idx = i;
  }
}

console.log("max " + max + " at index " + idx);`,
    bugs: [
      {
        line: 7,
        kind: "operator",
        explanation: "`nums[i] >= max` lets the second 12 overwrite the first, reporting index 3. To keep the FIRST max, use strict `>`.",
        fix: "  if (nums[i] > max) {",
      },
    ],
  },
  {
    id: "bh-countdown",
    title: "Countdown prints an extra step",
    difficulty: "easy",
    brief: "Count down from 5 to 1 into one string. Expected output: 5 4 3 2 1 (and nothing else).",
    hint: "Count the printed values — there is one too many. When exactly does the loop stop?",
    buggyCode: `// Count down from 5 to 1
let n = 5;
let out = "";

while (n >= 0) {
  out = out + n + " ";
  n--;
}

console.log(out);`,
    bugs: [
      {
        line: 5,
        kind: "condition",
        explanation: "`n >= 0` keeps looping at zero, so a trailing 0 is appended to the output. The countdown must stop after printing 1: use `n > 0`.",
        fix: "while (n > 0) {",
      },
    ],
  },
  {
    id: "bh-sort",
    title: "Sort in the wrong direction",
    difficulty: "medium",
    brief: "Bubble sort [5, 1, 4, 2, 8] ascending. Expected output: [8, 4, 2, 1, 5] reversed — i.e. 1 2 4 5 8.",
    hint: "Run it — the array comes out sorted, just backwards. Which comparison decides the swap?",
    buggyCode: `// Bubble sort ascending
let arr = [5, 1, 4, 2, 8];

for (let i = 0; i < arr.length - 1; i++) {
  for (let j = 0; j < arr.length - 1 - i; j++) {
    if (arr[j] < arr[j + 1]) {
      let temp = arr[j];
      arr[j] = arr[j + 1];
      arr[j + 1] = temp;
    }
  }
}

console.log(arr);`,
    bugs: [
      {
        line: 6,
        kind: "operator",
        explanation: "`arr[j] < arr[j + 1]` swaps when the left is smaller, producing a descending order. Ascending sort swaps on `arr[j] > arr[j + 1]`.",
        fix: "    if (arr[j] > arr[j + 1]) {",
      },
    ],
  },
  {
    id: "bh-factorial",
    title: "Recursive factorial shrinks too fast",
    difficulty: "medium",
    brief: "factorial(5) should print 120. It currently prints 15.",
    hint: "Trace the recursion tree in the Tree tab — how deep does it go?",
    buggyCode: `// Recursive factorial
function factorial(n) {
  if (n <= 1) {
    return 1;
  }
  return n * factorial(n - 2);
}

console.log(factorial(5));`,
    bugs: [
      {
        line: 6,
        kind: "off-by-one",
        explanation: "`factorial(n - 2)` skips every other factor, so 5 * 3 * 1 = 15. Each call must recurse by one: `factorial(n - 1)`.",
        fix: "  return n * factorial(n - 1);",
      },
    ],
  },
  {
    id: "bh-fibonacci",
    title: "Fibonacci mutates too fast",
    difficulty: "medium",
    brief: "Print the first 8 Fibonacci numbers: 0 1 1 2 3 5 8 13. The output explodes exponentially instead.",
    hint: "Two neighbouring lines are involved — think about the ORDER of the state updates.",
    buggyCode: `// First 8 Fibonacci numbers
let a = 0;
let b = 1;
let count = 0;

while (count < 8) {
  console.log(a);
  let next = a + b;
  b = next;
  a = b;
  count++;
}`,
    bugs: [
      {
        line: 9,
        kind: "assignment",
        explanation: "`b = next` runs BEFORE `a = b`, so `a` picks up the new value instead of the old `b`. Swap the two lines: `a = b;` first, then `b = next;`.",
        fix: "  a = b;",
      },
      {
        line: 10,
        kind: "assignment",
        explanation: "`a = b` must run while `b` still holds the OLD value. With the lines swapped it overwrites `a` with `next` — the sequence doubles instead of summing.",
        fix: "  b = next;",
      },
    ],
  },
  {
    id: "bh-grid",
    title: "Grid has extra rows and columns",
    difficulty: "hard",
    brief: "Print a 2-row grid of 3 columns, each row reading '* * * '. Two loop bounds are broken.",
    hint: "Count the stars per row AND the number of rows. Both counts are off by exactly one.",
    buggyCode: `// Print a 2x3 grid of stars
let grid = "";

for (let r = 0; r <= 2; r++) {
  let row = "";
  for (let c = 0; c <= 3; c++) {
    row = row + "* ";
  }
  grid = grid + row + "\\n";
}

console.log(grid);`,
    bugs: [
      {
        line: 4,
        kind: "off-by-one",
        explanation: "`r <= 2` iterates r = 0, 1, 2 — three rows instead of two. It must be `r < 2`.",
        fix: "for (let r = 0; r < 2; r++) {",
      },
      {
        line: 6,
        kind: "off-by-one",
        explanation: "`c <= 3` iterates c = 0..3 — four stars per row instead of three. It must be `c < 3`.",
        fix: "  for (let c = 0; c < 3; c++) {",
      },
    ],
  },
];

export const DIFFICULTY_STYLES: Record<HuntDifficulty, string> = {
  easy: "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  medium: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  hard: "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
};

// ---------------------------------------------------------------------------
// Grading
// ---------------------------------------------------------------------------

export interface HuntGrade {
  /** bug entries whose line was flagged by the user */
  found: HuntBug[];
  /** lines the user flagged that are actually innocent */
  falsePositives: number[];
  /** bugs the user missed */
  missed: HuntBug[];
  /** every bug found and nothing flagged wrongly */
  solved: boolean;
}

export function gradeBugHunt(ch: BugHuntChallenge, marked: number[]): HuntGrade {
  const markedSet = new Set(marked);
  const bugLineSet = new Set(ch.bugs.map((b) => b.line));
  const found = ch.bugs.filter((b) => markedSet.has(b.line));
  const missed = ch.bugs.filter((b) => !markedSet.has(b.line));
  const falsePositives = marked.filter((l) => !bugLineSet.has(l));
  return {
    found,
    missed,
    falsePositives,
    solved: missed.length === 0 && falsePositives.length === 0,
  };
}

export const bugLinesOf = (ch: BugHuntChallenge): number[] => ch.bugs.map((b) => b.line);

// ---------------------------------------------------------------------------
// XP — scaled by difficulty, penalized by hints, bonus for a clean first try
// ---------------------------------------------------------------------------

export const HUNT_XP: Record<HuntDifficulty, number> = {
  easy: 20,
  medium: 30,
  hard: 40,
};
export const HINT_PENALTY = 8;
export const FIRST_TRY_BONUS = 10;

/** XP for a perfect solve. Hint penalties floor at half the base value. */
export function huntXp(difficulty: HuntDifficulty, hintsUsed: number, attempts: number): number {
  const base = HUNT_XP[difficulty];
  let xp = base - hintsUsed * HINT_PENALTY;
  xp = Math.max(Math.round(base / 2), xp);
  if (attempts === 1 && hintsUsed === 0) xp += FIRST_TRY_BONUS;
  return xp;
}

// ---------------------------------------------------------------------------
// Per-hunt session persistence — in-progress marks, attempts and best times
// survive a page refresh. Key: cv_bughunt_v1
// ---------------------------------------------------------------------------

export interface HuntSession {
  /** lines currently marked as suspects */
  suspects: number[];
  attempts: number;
  hintsUsed: number;
  elapsedSec: number;
  solved: boolean;
}

const SESSION_KEY = "cv_bughunt_v1";

function readSessions(): Record<string, HuntSession> {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, HuntSession>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function loadHuntSessions(): Record<string, HuntSession> {
  if (typeof window === "undefined") return {};
  return readSessions();
}

export function saveHuntSession(id: string, session: HuntSession | null): void {
  if (typeof window === "undefined") return;
  try {
    const sessions = readSessions();
    if (session) sessions[id] = session;
    else delete sessions[id];
    localStorage.setItem(SESSION_KEY, JSON.stringify(sessions));
  } catch {
    // storage may be unavailable (private mode)
  }
}
