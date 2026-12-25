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
  {
    id: "ch-insert",
    title: "Add a new student",
    difficulty: "easy",
    prompt:
      "Insert a new student: id 6, name 'Satoshi', age 24, city 'Tokyo'. Then show all students to confirm.",
    hints: [
      "INSERT INTO students VALUES (6, 'Satoshi', 24, 'Tokyo'); adds the row.",
      "Follow it with SELECT * FROM students; to see the full table including the new row.",
    ],
    solution: "INSERT INTO students VALUES (6, 'Satoshi', 24, 'Tokyo');\nSELECT * FROM students;",
    expectedColumns: ["id", "name", "age", "city"],
    expectedRows: [
      [1, "Ada", 19, "London"],
      [2, "Grace", 22, "Berlin"],
      [3, "Linus", 20, "Oslo"],
      [4, "Marie", 23, "Paris"],
      [5, "Alan", 21, "London"],
      [6, "Satoshi", 24, "Tokyo"],
    ],
    ordered: true,
  },
  {
    id: "ch-update",
    title: "Change a student's city",
    difficulty: "easy",
    prompt:
      "Alan moved from London to Berlin. Update his city, then show all students to confirm.",
    hints: [
      "UPDATE students SET city = 'Berlin' WHERE id = 5; changes Alan's row.",
      "Always include a WHERE clause — without it, every row would be rewritten.",
    ],
    solution: "UPDATE students SET city = 'Berlin' WHERE id = 5;\nSELECT * FROM students ORDER BY id;",
    expectedColumns: ["id", "name", "age", "city"],
    expectedRows: [
      [1, "Ada", 19, "London"],
      [2, "Grace", 22, "Berlin"],
      [3, "Linus", 20, "Oslo"],
      [4, "Marie", 23, "Paris"],
      [5, "Alan", 21, "Berlin"],
    ],
    ordered: true,
  },
  {
    id: "ch-delete",
    title: "Remove a student",
    difficulty: "easy",
    prompt:
      "Delete the student with id 5 (Alan), then show the remaining students.",
    hints: [
      "DELETE FROM students WHERE id = 5; removes Alan's row.",
      "Without the WHERE clause, every row would be deleted — always include it.",
    ],
    solution: "DELETE FROM students WHERE id = 5;\nSELECT * FROM students ORDER BY id;",
    expectedColumns: ["id", "name", "age", "city"],
    expectedRows: [
      [1, "Ada", 19, "London"],
      [2, "Grace", 22, "Berlin"],
      [3, "Linus", 20, "Oslo"],
      [4, "Marie", 23, "Paris"],
    ],
    ordered: true,
  },
  {
    id: "ch-like",
    title: "Names starting with A",
    difficulty: "easy",
    prompt:
      "Show the names of students whose name starts with the letter 'A'.",
    hints: [
      "LIKE does pattern matching. '%' matches any sequence of characters.",
      "WHERE name LIKE 'A%' means 'starts with A'.",
    ],
    solution: "SELECT name FROM students WHERE name LIKE 'A%' ORDER BY name;",
    expectedColumns: ["name"],
    expectedRows: [["Ada"], ["Alan"]],
    ordered: true,
  },
  {
    id: "ch-in",
    title: "Students in London or Paris",
    difficulty: "easy",
    prompt:
      "Show the names of students whose city is either 'London' or 'Paris'.",
    hints: [
      "IN (...) checks whether a value matches any item in a list.",
      "WHERE city IN ('London', 'Paris') is shorter than two OR conditions.",
    ],
    solution: "SELECT name FROM students WHERE city IN ('London', 'Paris') ORDER BY name;",
    expectedColumns: ["name"],
    expectedRows: [["Ada"], ["Alan"], ["Marie"]],
    ordered: true,
  },
  {
    id: "ch-is-null",
    title: "Students without enrollments",
    difficulty: "medium",
    prompt:
      "Find students who have no enrollment at all — their grade should be NULL.",
    hints: [
      "LEFT JOIN keeps every student, padding missing enrollments with NULLs.",
      "Then filter with WHERE enrollments.grade IS NULL to keep only unmatched rows.",
    ],
    solution:
      "SELECT students.name FROM students LEFT JOIN enrollments ON students.id = enrollments.student_id WHERE enrollments.grade IS NULL;",
    expectedColumns: ["name"],
    expectedRows: [["Alan"]],
  },
  {
    id: "ch-constraint",
    title: "Duplicate key rejected",
    difficulty: "medium",
    prompt:
      "Try to insert another student with id 1 (Ada's id). The PRIMARY KEY constraint should reject it.",
    hints: [
      "INSERT INTO students VALUES (1, 'Duplicate', 99, 'Nowhere'); will fail.",
      "PRIMARY KEY means each id must be unique — the engine throws a constraint error.",
    ],
    solution: "INSERT INTO students VALUES (1, 'Duplicate', 99, 'Nowhere');",
    expectedColumns: [],
    expectedRows: [],
  },
  {
    id: "ch-three-join",
    title: "Full course roster",
    difficulty: "hard",
    prompt:
      "Show each enrollment with the student's name, the course title, and the grade — all three tables joined together.",
    hints: [
      "Chain two JOINs: students → enrollments → courses.",
      "students.id = enrollments.student_id, then enrollments.course_id = courses.id.",
    ],
    solution:
      "SELECT students.name, courses.title, enrollments.grade FROM students JOIN enrollments ON students.id = enrollments.student_id JOIN courses ON enrollments.course_id = courses.id ORDER BY students.name, courses.title;",
    expectedColumns: ["name", "title", "grade"],
    expectedRows: [
      ["Ada", "Algorithms", 8],
      ["Ada", "Databases", 9],
      ["Grace", "Databases", 10],
      ["Linus", "Algorithms", 7],
      ["Linus", "Networks", 9],
      ["Marie", "Databases", 6],
    ],
    ordered: true,
  },
  {
    id: "ch-enrollment-count",
    title: "Enrollments per course",
    difficulty: "medium",
    prompt:
      "For each course, show the course title and how many students are enrolled.",
    hints: [
      "Join courses with enrollments, then GROUP BY courses.title.",
      "COUNT(*) counts the enrollment rows per course.",
    ],
    solution:
      "SELECT courses.title, COUNT(*) AS n FROM courses JOIN enrollments ON courses.id = enrollments.course_id GROUP BY courses.title ORDER BY courses.title;",
    expectedColumns: ["title", "n"],
    expectedRows: [["Algorithms", 2], ["Databases", 3], ["Networks", 1]],
    ordered: true,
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
  {
    id: "like",
    title: "LIKE — pattern matching",
    syntax: "WHERE col LIKE 'pattern%';",
    why: "LIKE matches text against a pattern. '%' matches any sequence of characters, '_' matches exactly one character. Case-insensitive in this engine.",
    example: `CREATE TABLE s (name TEXT);\nINSERT INTO s VALUES ('Ada'), ('Alan'), ('Grace');\nSELECT name FROM s WHERE name LIKE 'A%';  -- Ada, Alan\nSELECT name FROM s WHERE name LIKE '%a%'; -- Ada, Alan, Grace`,
  },
  {
    id: "in-operator",
    title: "IN — match any value in a list",
    syntax: "WHERE col IN (v1, v2, ...);",
    why: "IN checks whether a column equals any value in a parenthesized list. Shorter than chaining OR conditions.",
    example: `CREATE TABLE s (name TEXT, city TEXT);\nINSERT INTO s VALUES ('Ada', 'London'), ('Grace', 'Berlin'), ('Alan', 'London');\nSELECT name FROM s WHERE city IN ('London', 'Paris');`,
  },
  {
    id: "is-null",
    title: "IS NULL — find missing values",
    syntax: "WHERE col IS NULL;",
    why: "IS NULL finds rows where a column has no value. Use IS NOT NULL for the opposite. Never use = NULL — it never matches.",
    example: `CREATE TABLE e (id INT, grade INT);\nINSERT INTO e VALUES (1, 9), (2, NULL);\nSELECT id FROM e WHERE grade IS NULL;  -- id 2`,
  },
  {
    id: "constraint-violation",
    title: "Constraint violations — PRIMARY KEY / UNIQUE",
    syntax: "INSERT INTO t VALUES (...);  -- fails if key already exists",
    why: "PRIMARY KEY forbids duplicate ids. UNIQUE forbids duplicate values in a column. The engine throws a clear error when you violate one.",
    example: `CREATE TABLE u (id INT PRIMARY KEY, email TEXT UNIQUE);\nINSERT INTO u VALUES (1, 'a@x.com');\nINSERT INTO u VALUES (1, 'b@x.com');  -- error: duplicate id\nINSERT INTO u VALUES (2, 'a@x.com');  -- error: duplicate email`,
  },
];
