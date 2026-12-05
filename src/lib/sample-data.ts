// ---------------------------------------------------------------------------
// Sample-data generator: turn CREATE TABLE DDL into plausible INSERT rows.
//
// Understands column-name hints (name, email, city, price, age, ...), SQL
// types, PRIMARY KEY sequences and FOREIGN KEY references between tables
// (referenced tables are generated first so FK values are valid).
// ---------------------------------------------------------------------------

export interface GeneratedTable {
  table: string;
  statements: string[];
}

interface DdlColumn {
  name: string;
  type: string;
  pk: boolean;
  refTable?: string;
  refCol?: string;
}

interface DdlTable {
  name: string;
  columns: DdlColumn[];
}

/** Pull just the CREATE TABLE statements out of a larger SQL script. */
export function extractDdl(code: string): string {
  const stmts = code
    .split(/;\s*/)
    .map((s) =>
      s
        .split("\n")
        .filter((line) => !/^\s*--/.test(line))
        .join("\n")
        .trim(),
    )
    .filter((s) => /^CREATE\s+TABLE\b/i.test(s) && s.length < 4000);
  return stmts
    .map((s) => (s.endsWith(";") ? s : `${s};`))
    .join("\n\n");
}

function parseDdl(ddl: string): DdlTable[] {
  const tables: DdlTable[] = [];
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([A-Za-z_]\w*)["`]?\s*\(/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ddl))) {
    const name = m[1];
    // find the matching closing paren (columns may contain parens, e.g. VARCHAR(50))
    let depth = 1;
    let i = re.lastIndex;
    while (i < ddl.length && depth > 0) {
      const c = ddl[i];
      if (c === "(") depth++;
      else if (c === ")") depth--;
      i++;
    }
    if (depth !== 0) break; // unbalanced DDL — take what we have
    const body = ddl.slice(re.lastIndex, i - 1);
    // split column defs on top-level commas
    const parts: string[] = [];
    let cur = "";
    let d = 0;
    for (const c of body) {
      if (c === "(") d++;
      if (c === ")") d--;
      if (c === "," && d === 0) {
        parts.push(cur);
        cur = "";
      } else cur += c;
    }
    if (cur.trim()) parts.push(cur);

    const columns: DdlColumn[] = [];
    for (const raw of parts) {
      const def = raw.trim().replace(/\s+/g, " ");
      if (!def) continue;
      const head = def.split(" ")[0].toUpperCase();
      if (["PRIMARY", "FOREIGN", "UNIQUE", "CHECK", "CONSTRAINT"].includes(head)) continue;
      const cm = /^["`]?([A-Za-z_]\w*)["`]?\s+([A-Za-z]+(\s*\([^)]*\))?)/.exec(def);
      if (!cm) continue;
      const col: DdlColumn = {
        name: cm[1],
        type: cm[2].replace(/\s+/g, "").toUpperCase(),
        pk: /PRIMARY\s*KEY/i.test(def),
      };
      const fk = /REFERENCES\s+["`]?([A-Za-z_]\w*)["`]?\s*(?:\(\s*["`]?([A-Za-z_]\w*)["`]?\s*\))?/i.exec(def);
      if (fk) {
        col.refTable = fk[1];
        col.refCol = fk[2];
      }
      columns.push(col);
    }
    if (columns.length) tables.push({ name, columns });
  }
  return tables;
}

// deterministic word pools — same DDL always produces the same rows
const NAMES = ["Ada", "Grace", "Linus", "Marie", "Nikola", "Rosalind", "Alan", "Edsger", "Barbara", "Donald"];
const CITIES = ["London", "Paris", "Berlin", "Tokyo", "Oslo", "Madrid", "Dublin", "Cairo"];
const COUNTRIES = ["UK", "France", "Germany", "Japan", "Norway", "Spain", "Ireland", "Egypt"];
const PRODUCTS = ["Dune", "Hyperion", "Neuromancer", "Foundation", "Solaris", "Ilium"];
const WORDS = ["alpha", "bravo", "delta", "orbit", "nova", "pixel", "quartz", "vector", "ember", "fjord"];
const EMAIL_DOMAINS = ["example.com", "mail.dev", "acme.io"];

function pick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(Math.floor(seed)) % arr.length];
}

function valueFor(
  col: DdlColumn,
  rowIndex: number,
  pkValues: Map<string, number[]>,
  seedBase: number,
): string | number | null {
  const name = col.name.toLowerCase();
  const seed = seedBase * 31 + rowIndex * 7 + name.length * 3;

  if (/is_|has_|_flag|active|enabled|verified/.test(name) || /BOOL/i.test(col.type)) {
    return (rowIndex + seed) % 2;
  }
  if (name.endsWith("id")) {
    if (col.pk) return rowIndex + 1;
    const ref = col.refTable ? pkValues.get(col.refTable.toLowerCase()) : undefined;
    if (ref && ref.length) return ref[seed % ref.length];
    return (seed % 5) + 1;
  }
  if (name.includes("email")) {
    return `${pick(WORDS, seed)}.${pick(NAMES, seed + 1).toLowerCase()}@${pick(EMAIL_DOMAINS, seed + 2)}`;
  }
  if (name.includes("city")) return pick(CITIES, seed);
  if (name.includes("country")) return pick(COUNTRIES, seed);
  if (name.includes("name")) return pick(NAMES, seed);
  if (name.includes("title")) return pick(PRODUCTS, seed);
  if (name.includes("age")) return 18 + ((seed + rowIndex * 3) % 50);
  if (/(price|amount|salary|cost|total|budget|fee|revenue)/.test(name)) {
    return 5 + ((seed * 13) % 480);
  }
  if (/(qty|quantity|stock|count|score|rating|level|points|weight)/.test(name)) {
    return 1 + ((seed * 7) % 50);
  }
  if (/(year|date|created|updated|time)/.test(name)) {
    return `2024-0${(seed % 9) + 1}-1${seed % 10}`;
  }
  if (name.includes("phone")) return `+1-555-0${100 + (seed % 900)}`;
  if (name.includes("desc") || name.includes("note") || name.includes("comment") || name.includes("item")) {
    return `${pick(WORDS, seed)} ${pick(WORDS, seed + 3)}`;
  }
  // fall back to the declared SQL type
  if (/INT|SERIAL|BIGINT|SMALLINT|NUMERIC|DECIMAL|REAL|DOUBLE|FLOAT/i.test(col.type)) {
    return col.pk ? rowIndex + 1 : 1 + ((seed * 11) % 99);
  }
  return pick(WORDS, seed);
}

/**
 * Generate INSERT statements for every CREATE TABLE in the DDL.
 * Tables referenced by foreign keys are generated first so FK columns
 * receive valid values from the referenced table's generated keys.
 */
export function generateSampleData(
  ddl: string,
  rowsPerTable = 5,
): { tables: GeneratedTable[]; error?: string } {
  const tables = parseDdl(ddl);
  if (!tables.length) {
    return {
      tables: [],
      error:
        "No CREATE TABLE statements found — paste DDL like CREATE TABLE users (id INT PRIMARY KEY, name TEXT);",
    };
  }

  const byName = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  const done = new Set<string>();
  const order: DdlTable[] = [];
  const visit = (t: DdlTable, seen: Set<string> = new Set()) => {
    if (done.has(t.name.toLowerCase()) || seen.has(t.name.toLowerCase())) return;
    seen.add(t.name.toLowerCase());
    for (const c of t.columns) {
      if (c.refTable) {
        const ref = byName.get(c.refTable.toLowerCase());
        if (ref) visit(ref, seen);
      }
    }
    done.add(t.name.toLowerCase());
    order.push(t);
  };
  tables.forEach((t) => visit(t));

  const pkValues = new Map<string, number[]>();
  const generated = new Map<string, GeneratedTable>();
  for (const t of order) {
    const statements: string[] = [];
    const pkCols = t.columns.filter((c) => c.pk);
    for (let r = 0; r < rowsPerTable; r++) {
      const vals = t.columns.map((c, ci) => valueFor(c, r, pkValues, t.name.length * 13 + ci));
      const literal = vals
        .map((v) => (typeof v === "string" ? `'${v.replace(/'/g, "''")}'` : v === null ? "NULL" : String(v)))
        .join(", ");
      statements.push(`INSERT INTO ${t.name} VALUES (${literal});`);
      for (const pk of pkCols) {
        const idx = t.columns.findIndex((c) => c.name === pk.name);
        const v = vals[idx];
        if (typeof v === "number") {
          const list = pkValues.get(t.name.toLowerCase()) ?? [];
          list.push(v);
          pkValues.set(t.name.toLowerCase(), list);
        }
      }
    }
    generated.set(t.name, { table: t.name, statements });
  }

  // keep the user's original DDL order for display
  const out = tables
    .map((t) => generated.get(t.name))
    .filter((t): t is GeneratedTable => !!t);
  return { tables: out };
}
