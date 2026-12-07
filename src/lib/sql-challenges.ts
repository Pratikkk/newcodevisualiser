// ---------------------------------------------------------------------------
// SQL learning lab data: the practice schema, graded query challenges and the
// syntax cheat sheet. Pure data + pure checking helpers — the SqlLearnPanel
// renders it and runs user queries through the mini engine locally.
// ---------------------------------------------------------------------------

import { SqlValue } from "@/lib/sql-engine";

/** The fixed practice database every challenge runs against. */
export const CHALLENGE_SETUP = `CREATE TABLE students (
  id INT PRIMARY KEY,
  name TEXT,
  age INT,
  city TEXT
);

CREATE TABLE courses (
  id INT PRIMARY KEY,
  title TEXT,
  teacher TEXT
);

CREATE TABLE enrollments (
  student_id INT REFERENCES students(id),
  course_id INT REFERENCES courses(id),
  grade INT
);

INSERT INTO students VALUES
  (1, 'Ada', 19, 'London'),
  (2, 'Grace', 22, 'Berlin'),
  (3, 'Linus', 20, 'Oslo'),
  (4, 'Marie', 23, 'Paris'),
  (5, 'Alan', 21, 'London');

INSERT INTO courses VALUES
  (101, 'Databases', 'Dr. Codd'),
  (102, 'Algorithms', 'Dr. Knuth'),
  (103, 'Networks', 'Dr. Cerf');

INSERT INTO enrollments VALUES
  (1, 101, 9),
  (1, 102, 8),
  (2, 101, 10),
  (3, 102, 7),
  (3, 103, 9),
  (4, 101, 6);`;

export type Difficulty = "easy" | "medium" | "hard";

export interface SqlChallenge {
  id: string;
  title: string;
  difficulty: Difficulty;
  /** what the learner is asked to produce */
  prompt: string;
  /** progressive nudges, revealed one at a time */
  hints: string[];
  /** reference solution — revealed on demand */
  solution: string;
  /** expected result columns (names are not compared, values are) */
  expectedColumns: string[];
  expectedRows: SqlValue[][];
  /** true = row order matters (only for ORDER BY challenges) */
  ordered?: boolean;
}

export const SQL_CHALLENGES: SqlChallenge[] = [
  {
    id: "ch-order",
    title: "Roster, alphabetically",
    difficulty: "easy",
    prompt:
      "Show every student's name and age, sorted alphabetically by name (A first).",
    hints: [
      "You need two columns: name and age. List them after SELECT.",
      "Use ORDER BY name — ascending (ASC) is the default direction.",
    ],
    solution: "SELECT name, age FROM students ORDER BY name;",
    expectedColumns: ["name", "age"],
    expectedRows: [
      ["Ada", 19],
      ["Alan", 21],
      ["Grace", 22],
      ["Linus", 20],
      ["Marie", 23],
    ],
    ordered: true,
  },
  {
    id: "ch-where",
    title: "Who lives in London?",
    difficulty: "easy",
    prompt: "Show the names of the students whose city is exactly 'London'.",
    hints: [
      "The WHERE clause filters rows before anything else happens.",
      "Text values need single quotes: WHERE city = 'London'.",
    ],
    solution: "SELECT name FROM students WHERE city = 'London';",
    expectedColumns: ["name"],
    expectedRows: [["Ada"], ["Alan"]],
  },
  {
    id: "ch-count",
    title: "How many students?",
    difficulty: "easy",
    prompt: "Return a single row with the total number of students.",
    hints: [
      "COUNT(*) counts rows — it returns one number for the whole table.",
      "SELECT COUNT(*) FROM students; gives the column a name like count(*). Try COUNT(*) AS total.",
    ],
    solution: "SELECT COUNT(*) AS total FROM students;",
    expectedColumns: ["total"],
    expectedRows: [[5]],
  },
  {
    id: "ch-distinct",
    title: "Unique cities",
    difficulty: "medium",
    prompt:
      "List each distinct city of the students — no duplicates (London appears twice in the table).",
    hints: [
      "DISTINCT removes duplicate rows from the result.",
      "It goes right after SELECT: SELECT DISTINCT city ...",
    ],
    solution: "SELECT DISTINCT city FROM students;",
    expectedColumns: ["city"],
    expectedRows: [["London"], ["Berlin"], ["Oslo"], ["Paris"]],
  },
  {
    id: "ch-groupby",
    title: "Students per city",
    difficulty: "medium",
    prompt:
      "For each city, show the city name and how many students live there.",
    hints: [
      "GROUP BY city collects the rows of each city into one group.",
      "Combine it with COUNT(*) to count each group: SELECT city, COUNT(*) ... GROUP BY city.",
    ],
    solution: "SELECT city, COUNT(*) AS n FROM students GROUP BY city;",
    expectedColumns: ["city", "n"],
    expectedRows: [["London", 2], ["Berlin", 1], ["Oslo", 1], ["Paris", 1]],
  },
  {
    id: "ch-having",
    title: "Crowded cities only",
    difficulty: "medium",
    prompt:
      "Show the cities that have MORE THAN 1 student, with the count. (WHERE can't filter groups — that's HAVING's job.)",
    hints: [
      "First group: GROUP BY city with COUNT(*).",
      "Then filter the groups with HAVING COUNT(*) > 1 — HAVING runs after grouping, WHERE runs before.",
    ],
    solution:
      "SELECT city, COUNT(*) AS n FROM students GROUP BY city HAVING COUNT(*) > 1;",
    expectedColumns: ["city", "n"],
    expectedRows: [["London", 2]],
  },
  {
    id: "ch-join",
    title: "Names with grades",
    difficulty: "medium",
    prompt:
      "Join students with enrollments so each row shows a student's name and the grade they got.",
    hints: [
      "JOIN needs an ON condition that links the tables: students.id = enrollments.student_id.",
      "SELECT students.name, enrollments.grade FROM students JOIN enrollments ON students.id = enrollments.student_id;",
    ],
    solution:
      "SELECT students.name, enrollments.grade FROM students JOIN enrollments ON students.id = enrollments.student_id;",
    expectedColumns: ["name", "grade"],
    expectedRows: [
      ["Ada", 9],
      ["Ada", 8],
      ["Grace", 10],
      ["Linus", 7],
      ["Linus", 9],
      ["Marie", 6],
    ],
  },
  {
    id: "ch-leftjoin",
    title: "Everyone, even without courses",
    difficulty: "hard",
    prompt:
      "List every student's name with their grade — but ALSO include students who have no enrollment (their grade shows as NULL). Hint: 7 rows.",
    hints: [
      "An INNER JOIN drops Alan because he has no matching enrollment row.",
      "A LEFT JOIN keeps every left-table row, padding missing matches with NULLs.",
    ],
    solution:
      "SELECT students.name, enrollments.grade FROM students LEFT JOIN enrollments ON students.id = enrollments.student_id;",
    expectedColumns: ["name", "grade"],
    expectedRows: [
      ["Ada", 9],
      ["Ada", 8],
      ["Grace", 10],
      ["Linus", 7],
      ["Linus", 9],
      ["Marie", 6],
      ["Alan", null],
    ],
  },
  {
    id: "ch-avg-having",
    title: "Strong courses",
    difficulty: "hard",
    prompt:
      "For each course, compute the average grade — but only keep courses whose average grade is above 7.5. Show course_id and the average.",
    hints: [
      "Group the enrollments: GROUP BY course_id, and compute AVG(grade).",
      "Filter the groups with HAVING AVG(grade) > 7.5 — course 102's average is exactly 7.5, so it must NOT appear.",
    ],
    solution:
      "SELECT course_id, AVG(grade) AS avg_grade FROM enrollments GROUP BY course_id HAVING AVG(grade) > 7.5;",
    expectedColumns: ["course_id", "avg_grade"],
    expectedRows: [[101, 8.33], [103, 9]],
  },
];

// ---------------------------------------------------------------------------
// Result comparison — values only (column names ignored), case-insensitive
// strings, numeric equality for numbers, NULL-aware. Row order matters only
// for challenges flagged `ordered`.
// ---------------------------------------------------------------------------

function normCell(v: SqlValue): string {
  if (v === null) return "\u0000";
  if (typeof v === "number") return `n:${v}`;
  return `s:${String(v).trim().toLowerCase()}`;
}

function normRows(rows: SqlValue[][]): string[] {
  return rows.map((r) => r.map(normCell).join("\u0001"));
}

export function rowsMatch(
  got: SqlValue[][],
  expected: SqlValue[][],
  ordered?: boolean,
): boolean {
  if (got.length !== expected.length) return false;
  const g = normRows(got);
  const e = normRows(expected);
  if (ordered) return g.every((row, i) => row === e[i]);
  const gs = [...g].sort();
  const es = [...e].sort();
  return gs.every((row, i) => row === es[i]);
}

// ---------------------------------------------------------------------------
// Cheat sheet: searchable quick reference. Each entry's example can be loaded
// straight into the editor.
// ---------------------------------------------------------------------------

export interface CheatEntry {
  id: string;
  title: string;
  syntax: string;
  why: string;
  example: string;
}

export const CHEAT_SHEET: CheatEntry[] = [
  {
    id: "select",
    title: "SELECT — pick columns",
    syntax: "SELECT col1, col2 FROM table;",
    why: "Reads rows from a table. * means every column. Add AS to rename a column in the result.",
    example: `CREATE TABLE t (id INT, name TEXT);\nINSERT INTO t VALUES (1, 'Ada');\nSELECT id, name FROM t;\nSELECT name AS who FROM t;`,
  },
  {
    id: "where",
    title: "WHERE — filter rows",
    syntax: "SELECT ... FROM t WHERE condition;",
    why: "Keeps only rows matching the condition. Combine with AND / OR, use IN (...) for lists, LIKE for patterns, IS NULL for missing values.",
    example: `CREATE TABLE e (id INT, dept TEXT, salary INT);\nINSERT INTO e VALUES (1, 'eng', 120), (2, 'sci', 90);\nSELECT id FROM e WHERE dept = 'eng' AND salary > 100;\nSELECT id FROM e WHERE dept IN ('eng', 'sci');\nSELECT id FROM e WHERE dept LIKE 's%';`,
  },
  {
    id: "order-limit",
    title: "ORDER BY & LIMIT — sort and trim",
    syntax: "SELECT ... ORDER BY col [ASC|DESC] LIMIT n;",
    why: "ORDER BY sorts the result (ASC default, DESC for biggest-first). LIMIT keeps only the first n rows — the classic 'top 3' query.",
    example: `CREATE TABLE s (id INT, score INT);\nINSERT INTO s VALUES (1, 70), (2, 95), (3, 80);\nSELECT id, score FROM s ORDER BY score DESC LIMIT 2;`,
  },
  {
    id: "distinct",
    title: "DISTINCT — remove duplicates",
    syntax: "SELECT DISTINCT col FROM t;",
    why: "Collapses duplicate rows into one each. Useful for 'which values exist?' questions.",
    example: `CREATE TABLE v (city TEXT);\nINSERT INTO v VALUES ('London'), ('London'), ('Oslo');\nSELECT DISTINCT city FROM v;`,
  },
  {
    id: "groupby",
    title: "GROUP BY — aggregate per group",
    syntax: "SELECT col, COUNT(*) FROM t GROUP BY col;",
    why: "Splits rows into groups and computes one result row per group. Every plain column in the SELECT must be in the GROUP BY (or wrapped in an aggregate).",
    example: `CREATE TABLE o (region TEXT, amount INT);\nINSERT INTO o VALUES ('n', 10), ('n', 20), ('s', 5);\nSELECT region, SUM(amount) AS total FROM o GROUP BY region;`,
  },
  {
    id: "having",
    title: "HAVING — filter groups",
    syntax: "SELECT ... GROUP BY col HAVING COUNT(*) > 2;",
    why: "WHERE filters rows BEFORE grouping; HAVING filters groups AFTER. HAVING can use aggregates, WHERE cannot.",
    example: `CREATE TABLE o (region TEXT, amount INT);\nINSERT INTO o VALUES ('n', 10), ('n', 20), ('s', 5);\nSELECT region, COUNT(*) FROM o GROUP BY region HAVING COUNT(*) > 1;`,
  },
  {
    id: "aggregates",
    title: "Aggregates — COUNT / SUM / AVG / MIN / MAX",
    syntax: "SELECT COUNT(*), AVG(col) FROM t;",
    why: "Collapse many rows into one summary row. COUNT(*) counts rows; the others ignore NULL values.",
    example: `CREATE TABLE p (price INT);\nINSERT INTO p VALUES (10), (20), (30);\nSELECT COUNT(*) AS n, SUM(price) AS total, AVG(price) AS avg FROM p;`,
  },
  {
    id: "inner-join",
    title: "INNER JOIN — match rows from two tables",
    syntax: "SELECT ... FROM a JOIN b ON a.key = b.key;",
    why: "Pairs each left row with matching right rows. Rows with no match disappear — the join flow panel shows exactly which ones matched.",
    example: `CREATE TABLE users (id INT, name TEXT);\nCREATE TABLE orders (id INT, user_id INT, item TEXT);\nINSERT INTO users VALUES (1, 'Ada');\nINSERT INTO orders VALUES (10, 1, 'keyboard');\nSELECT name, item FROM users JOIN orders ON users.id = orders.user_id;`,
  },
  {
    id: "outer-join",
    title: "LEFT / RIGHT JOIN — keep unmatched rows",
    syntax: "SELECT ... FROM a LEFT JOIN b ON a.key = b.key;",
    why: "LEFT JOIN keeps every left row, filling missing matches with NULLs. RIGHT JOIN keeps every right row instead.",
    example: `CREATE TABLE users (id INT, name TEXT);\nCREATE TABLE orders (id INT, user_id INT, item TEXT);\nINSERT INTO users VALUES (1, 'Ada'), (2, 'Ben');\nINSERT INTO orders VALUES (10, 1, 'keyboard');\nSELECT name, item FROM users LEFT JOIN orders ON users.id = orders.user_id;`,
  },
  {
    id: "dml",
    title: "INSERT / UPDATE / DELETE — change data",
    syntax: "INSERT INTO t VALUES (...);  UPDATE t SET col = v WHERE ...;  DELETE FROM t WHERE ...;",
    why: "INSERT adds rows, UPDATE changes existing rows, DELETE removes them. Always put a WHERE on UPDATE and DELETE — without one they hit every row!",
    example: `CREATE TABLE t (id INT, name TEXT);\nINSERT INTO t VALUES (1, 'Ada');\nUPDATE t SET name = 'Grace' WHERE id = 1;\nDELETE FROM t WHERE id = 1;`,
  },
  {
    id: "ddl",
    title: "CREATE TABLE & constraints — keys",
    syntax: "CREATE TABLE t (id INT PRIMARY KEY, email TEXT UNIQUE);",
    why: "PRIMARY KEY makes each row uniquely identifiable — duplicates are rejected. UNIQUE forbids repeated values in a column. REFERENCES links a column to another table (a foreign key).",
    example: `CREATE TABLE users (id INT PRIMARY KEY, email TEXT UNIQUE);\nINSERT INTO users VALUES (1, 'a@x.com');\n-- try inserting the same id or email again to see the constraint fire`,
  },
];
