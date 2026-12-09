// ---------------------------------------------------------------------------
// Lexer + Parser for a JavaScript subset used by the Code Visualizer
// Supports: let/const/var (incl. multi-declarators & destructuring patterns),
// arithmetic & logic ops (incl. ??), if/else, while, do-while, for, for-of,
// for-in, switch, try/catch/finally, break/continue, functions (decls,
// expressions, arrows, recursion), classes (constructor + methods, `new`,
// `this`), objects & arrays (incl. spread), console.log, Math.* helpers,
// ternary, optional chaining, compound assignment, ++/--, template literals.
// ---------------------------------------------------------------------------

export interface Token {
  type: "num" | "str" | "ident" | "punct" | "tmpl" | "eof";
  value: string;
  line: number;
  col: number;
  /** for tmpl tokens: interleaved literal text and pre-tokenized expressions */
  parts?: Array<string | Token[]>;
}

export const KEYWORDS = new Set([
  "let",
  "const",
  "var",
  "if",
  "else",
  "while",
  "for",
  "break",
  "continue",
  "function",
  "return",
  "true",
  "false",
  "null",
  "undefined",
  "of",
  "in",
  "do",
  "switch",
  "case",
  "default",
  "try",
  "catch",
  "finally",
  "throw",
  "class",
  "new",
  "this",
]);

export class SyntaxErrorX extends Error {
  line: number;
  constructor(message: string, line: number) {
    super(message);
    this.name = "SyntaxError";
    this.line = line;
  }
}

export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const n = src.length;

  const push = (type: Token["type"], value: string, col: number, parts?: Array<string | Token[]>) => {
    tokens.push({ type, value, line, col, parts });
  };

  while (i < n) {
    const c = src[i];
    const col = i - lineStart + 1;

    // whitespace / newlines
    if (c === "\n") {
      line++;
      i++;
      lineStart = i;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      i++;
      continue;
    }

    // comments
    if (c === "/" && src[i + 1] === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const startLine = line;
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") {
          line++;
          lineStart = i + 1;
        }
        i++;
      }
      if (i >= n) throw new SyntaxErrorX("Unterminated block comment", startLine);
      i += 2;
      continue;
    }

    // numbers
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i;
      while (j < n && /[0-9._]/.test(src[j])) j++;
      if (src[j] === "e" || src[j] === "E") {
        j++;
        if (src[j] === "+" || src[j] === "-") j++;
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      const raw = src.slice(i, j).replace(/_/g, "");
      push("num", raw, col);
      i = j;
      continue;
    }

    // template literals: split into literal chunks and `${expr}` segments
    if (c === "`") {
      const startLine = line;
      let j = i + 1;
      const parts: Array<string | Token[]> = [];
      let lit = "";
      while (j < n && src[j] !== "`") {
        if (src[j] === "\\") {
          const nxt = src[j + 1];
          const map: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "`": "`", "$": "$" };
          lit += map[nxt] ?? nxt;
          j += 2;
          continue;
        }
        if (src[j] === "$" && src[j + 1] === "{") {
          // find the matching close brace (respecting nested braces/strings)
          let depth = 1;
          let k = j + 2;
          while (k < n && depth > 0) {
            if (src[k] === "{") depth++;
            else if (src[k] === "}") depth--;
            else if (src[k] === '"' || src[k] === "'" || src[k] === "`") {
              const q = src[k];
              k++;
              while (k < n && src[k] !== q) {
                if (src[k] === "\\") k++;
                k++;
              }
            }
            k++;
          }
          if (depth !== 0) throw new SyntaxErrorX("Unterminated template expression", startLine);
          if (lit) {
            parts.push(lit);
            lit = "";
          }
          parts.push(tokenize(src.slice(j + 2, k - 1)));
          j = k;
          continue;
        }
        if (src[j] === "\n") {
          line++;
          lineStart = j + 1;
        }
        lit += src[j];
        j++;
      }
      if (j >= n) throw new SyntaxErrorX("Unterminated template literal", startLine);
      if (lit) parts.push(lit);
      push("tmpl", "", col, parts);
      i = j + 1;
      continue;
    }

    // strings
    if (c === '"' || c === "'") {
      const quote = c;
      const startLine = line;
      let j = i + 1;
      let out = "";
      while (j < n && src[j] !== quote) {
        if (src[j] === "\n") {
          line++;
          lineStart = j + 1;
        }
        if (src[j] === "\\") {
          const nxt = src[j + 1];
          const map: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"' };
          out += map[nxt] ?? nxt;
          j += 2;
        } else {
          out += src[j];
          j++;
        }
      }
      if (j >= n) throw new SyntaxErrorX("Unterminated string literal", startLine);
      push("str", out, col);
      i = j + 1;
      continue;
    }

    // identifiers / keywords
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
      const word = src.slice(i, j);
      push("ident", word, col);
      i = j;
      continue;
    }

    // operators / punctuation (longest match first)
    const three = src.slice(i, i + 3);
    if (three === "===" || three === "!==" || three === "**=" || three === "...") {
      push("punct", three, col);
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    const ops2 = ["==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "%=", "++", "--", "=>", "??", "?.", "&&=", "||="];
    if (ops2.includes(two)) {
      push("punct", two, col);
      i += 2;
      continue;
    }
    if ("+-*/%=<>!:;,()[]{}.?".includes(c)) {
      push("punct", c, col);
      i += 1;
      continue;
    }
    throw new SyntaxErrorX(`Unexpected character '${c}'`, line);
  }

  tokens.push({ type: "eof", value: "", line, col: n - lineStart + 1 });
  return tokens;
}

// ----------------------------- AST ---------------------------------------

export type Expr =
  | { kind: "Num"; value: number; line: number }
  | { kind: "Str"; value: string; line: number }
  | { kind: "Bool"; value: boolean; line: number }
  | { kind: "Null"; line: number }
  | { kind: "Undef"; line: number }
  | { kind: "Ident"; name: string; line: number }
  | { kind: "This"; line: number }
  | { kind: "Unary"; op: string; arg: Expr; line: number }
  | { kind: "Binary"; op: string; left: Expr; right: Expr; line: number }
  | { kind: "Logical"; op: "&&" | "||" | "??"; left: Expr; right: Expr; line: number }
  | { kind: "Assign"; op: string; target: Expr; value: Expr; line: number }
  | { kind: "Ternary"; test: Expr; cons: Expr; alt: Expr; line: number }
  | { kind: "Call"; callee: Expr; args: Expr[]; line: number; optional?: boolean }
  | { kind: "New"; callee: Expr; args: Expr[]; line: number }
  | { kind: "Member"; obj: Expr; prop: string; computed: boolean; index?: Expr; line: number; optional?: boolean }
  | { kind: "ArrayLit"; items: Expr[]; line: number }
  | { kind: "ObjectLit"; props: ObjectProp[]; line: number }
  | { kind: "Spread"; arg: Expr; line: number }
  | { kind: "Update"; op: "++" | "--"; prefix: boolean; target: Expr; line: number }
  | { kind: "Template"; parts: Array<string | Expr>; line: number }
  | { kind: "ArrowFn"; name?: string; params: string[]; body: Stmt[] | Expr; line: number }
  | { kind: "FnExpr"; name?: string; params: string[]; body: Stmt[]; line: number };

export interface ObjectProp {
  key: string;
  computed?: Expr;
  value: Expr;
}

export interface BindingEntry {
  name: string;
  /** for object patterns: source property name if it differs (e.g. {b: alias}) */
  prop?: string;
}

export interface BindingPattern {
  kind: "array" | "object";
  entries: BindingEntry[];
}

export type Stmt =
  | { kind: "VarDecl"; decl: "let" | "const" | "var"; decls: VarDeclarator[]; line: number }
  | { kind: "ExprStmt"; expr: Expr; line: number }
  | { kind: "Block"; body: Stmt[]; line: number }
  | { kind: "If"; test: Expr; cons: Stmt[]; alt?: Stmt[]; line: number }
  | { kind: "While"; test: Expr; body: Stmt[]; line: number }
  | { kind: "DoWhile"; test: Expr; body: Stmt[]; line: number }
  | { kind: "For"; init?: Stmt; test?: Expr; update?: Expr; body: Stmt[]; line: number }
  | { kind: "ForOf"; decl: "let" | "const" | null; pattern: string | BindingPattern; iterable: Expr; body: Stmt[]; line: number }
  | { kind: "ForIn"; decl: "let" | "const" | null; pattern: string | BindingPattern; object: Expr; body: Stmt[]; line: number }
  | { kind: "Switch"; discriminant: Expr; cases: SwitchCase[]; line: number }
  | { kind: "Try"; body: Stmt[]; catchParam?: string; catchBody?: Stmt[]; finallyBody?: Stmt[]; line: number }
  | { kind: "Throw"; expr: Expr; line: number }
  | { kind: "Break"; line: number }
  | { kind: "Continue"; line: number }
  | { kind: "Return"; value?: Expr; line: number }
  | { kind: "FuncDecl"; name: string; params: string[]; body: Stmt[]; line: number }
  | { kind: "ClassDecl"; name: string; ctor?: FuncDecl; methods: FuncDecl[]; line: number };

export type FuncDecl = Extract<Stmt, { kind: "FuncDecl" }>;

export interface VarDeclarator {
  name?: string;
  pattern?: BindingPattern;
  init?: Expr;
}

export interface SwitchCase {
  test?: Expr; // undefined = default
  body: Stmt[];
}

export interface Program {
  body: Stmt[];
}

// ----------------------------- Parser ------------------------------------

const ASSIGN_OPS = ["=", "+=", "-=", "*=", "/=", "%=", "**=", "&&=", "||="];

class Parser {
  tokens: Token[];
  pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  next(): Token {
    const t = this.tokens[this.pos];
    if (t.type !== "eof") this.pos++;
    return t;
  }

  isPunct(value: string, offset = 0): boolean {
    const t = this.peek(offset);
    return t.type === "punct" && t.value === value;
  }

  isKeyword(word: string, offset = 0): boolean {
    const t = this.peek(offset);
    return t.type === "ident" && t.value === word;
  }

  expectPunct(value: string): Token {
    const t = this.peek();
    if (t.type === "punct" && t.value === value) return this.next();
    throw new SyntaxErrorX(`Expected '${value}' but found '${t.value || "end of input"}'`, t.line);
  }

  parseProgram(): Program {
    const body = this.parseStatements(null);
    const t = this.peek();
    if (t.type !== "eof") {
      throw new SyntaxErrorX(`Unexpected token '${t.value}'`, t.line);
    }
    return { body };
  }

  parseStatements(until: string | null): Stmt[] {
    const stmts: Stmt[] = [];
    while (true) {
      const t = this.peek();
      if (t.type === "eof") {
        if (until) throw new SyntaxErrorX(`Expected '${until}' before end of input`, t.line);
        return stmts;
      }
      if (until && this.isPunct(until)) {
        this.next();
        return stmts;
      }
      if (this.isPunct(";")) {
        this.next();
        continue;
      }
      stmts.push(this.parseStatement());
    }
  }

  parseStatement(): Stmt {
    const t = this.peek();

    if (t.type === "ident") {
      switch (t.value) {
        case "let":
        case "const":
        case "var":
          return this.parseVarDecl();
        case "if":
          return this.parseIf();
        case "while":
          return this.parseWhile();
        case "do":
          return this.parseDoWhile();
        case "for":
          return this.parseFor();
        case "switch":
          return this.parseSwitch();
        case "try":
          return this.parseTry();
        case "throw": {
          this.next();
          const expr = this.parseExpression();
          this.eatSemi();
          return { kind: "Throw", expr, line: t.line };
        }
        case "class":
          return this.parseClass();
        case "break": {
          this.next();
          this.eatSemi();
          return { kind: "Break", line: t.line };
        }
        case "continue": {
          this.next();
          this.eatSemi();
          return { kind: "Continue", line: t.line };
        }
        case "return": {
          this.next();
          let value: Expr | undefined;
          if (!this.isPunct(";") && !this.isPunct("}") && this.peek().type !== "eof") {
            value = this.parseExpression();
          }
          this.eatSemi();
          return { kind: "Return", value, line: t.line };
        }
        case "function": {
          return this.parseFuncDecl();
        }
      }
    }

    // a bare `{ ... }` block
    if (this.isPunct("{")) {
      this.next();
      const body = this.parseStatements("}");
      return { kind: "Block", body, line: t.line };
    }

    // expression statement
    const expr = this.parseExpression();
    this.eatSemi();
    return { kind: "ExprStmt", expr, line: t.line };
  }

  eatSemi() {
    if (this.isPunct(";")) this.next();
  }

  /** Parse a binding: a plain name, or an array/object destructuring pattern. */
  parseBinding(): { name?: string; pattern?: BindingPattern } {
    const t = this.peek();
    if (this.isPunct("[")) {
      this.next();
      const entries: BindingEntry[] = [];
      while (!this.isPunct("]")) {
        const el = this.peek();
        if (el.type !== "ident" || KEYWORDS.has(el.value)) {
          throw new SyntaxErrorX(`Expected a variable name in destructuring pattern`, el.line);
        }
        this.next();
        entries.push({ name: el.value });
        if (this.isPunct(",")) this.next();
      }
      this.expectPunct("]");
      return { pattern: { kind: "array", entries } };
    }
    if (this.isPunct("{")) {
      this.next();
      const entries: BindingEntry[] = [];
      while (!this.isPunct("}")) {
        const el = this.peek();
        if (el.type !== "ident" || KEYWORDS.has(el.value)) {
          throw new SyntaxErrorX(`Expected a property name in destructuring pattern`, el.line);
        }
        this.next();
        if (this.isPunct(":")) {
          // {prop: alias}
          this.next();
          const alias = this.peek();
          if (alias.type !== "ident" || KEYWORDS.has(alias.value)) {
            throw new SyntaxErrorX(`Expected a variable name after ':' in destructuring pattern`, alias.line);
          }
          this.next();
          entries.push({ name: alias.value, prop: el.value });
        } else {
          entries.push({ name: el.value });
        }
        if (this.isPunct(",")) this.next();
      }
      this.expectPunct("}");
      return { pattern: { kind: "object", entries } };
    }
    if (t.type !== "ident" || KEYWORDS.has(t.value)) {
      throw new SyntaxErrorX(`Expected a variable name but found '${t.value || "end of input"}'`, t.line);
    }
    this.next();
    return { name: t.value };
  }

  parseVarDecl(): Stmt {
    const kw = this.next();
    const decls: VarDeclarator[] = [];
    while (true) {
      const binding = this.parseBinding();
      let init: Expr | undefined;
      if (this.isPunct("=")) {
        this.next();
        init = this.parseAssignment();
      }
      decls.push({ ...binding, init });
      if (this.isPunct(",")) {
        this.next();
        continue;
      }
      break;
    }
    this.eatSemi();
    return { kind: "VarDecl", decl: kw.value as "let" | "const" | "var", decls, line: kw.line };
  }

  parseIf(): Stmt {
    const tok = this.next();
    this.expectPunct("(");
    const test = this.parseExpression();
    this.expectPunct(")");
    const cons = this.parseBody();
    let alt: Stmt[] | undefined;
    if (this.isKeyword("else")) {
      this.next();
      if (this.isKeyword("if")) {
        alt = [this.parseIf()];
      } else {
        alt = this.parseBody();
      }
    }
    return { kind: "If", test, cons, alt, line: tok.line };
  }

  parseWhile(): Stmt {
    const tok = this.next();
    this.expectPunct("(");
    const test = this.parseExpression();
    this.expectPunct(")");
    const body = this.parseBody();
    return { kind: "While", test, body, line: tok.line };
  }

  parseDoWhile(): Stmt {
    const tok = this.next();
    const body = this.parseBody();
    if (!this.isKeyword("while")) {
      const t = this.peek();
      throw new SyntaxErrorX(`Expected 'while' after do body`, t.line);
    }
    this.next();
    this.expectPunct("(");
    const test = this.parseExpression();
    this.expectPunct(")");
    this.eatSemi();
    return { kind: "DoWhile", test, body, line: tok.line };
  }

  parseFor(): Stmt {
    const tok = this.next();
    this.expectPunct("(");

    // for-of / for-in: `for (let x of iter)` / `for (const k in obj)`
    const isDecl = this.isKeyword("let") || this.isKeyword("const") || this.isKeyword("var");
    if (isDecl || (!this.isPunct(";") && (this.looksLikeOfIn(1)))) {
      let decl: "let" | "const" | null = null;
      let binding: { name?: string; pattern?: BindingPattern };
      if (isDecl) {
        decl = this.next().value as "let" | "const";
        binding = this.parseBinding();
      } else {
        binding = this.parseBinding();
      }
      if (this.isKeyword("of")) {
        this.next();
        const iterable = this.parseExpression();
        this.expectPunct(")");
        const body = this.parseBody();
        return { kind: "ForOf", decl, pattern: (binding.name ?? binding.pattern) as string | BindingPattern, iterable, body, line: tok.line };
      }
      if (this.isKeyword("in")) {
        this.next();
        const object = this.parseExpression();
        this.expectPunct(")");
        const body = this.parseBody();
        return { kind: "ForIn", decl, pattern: (binding.name ?? binding.pattern) as string | BindingPattern, object, body, line: tok.line };
      }
      // it was actually a classic for loop with a declaration — continue below
      // with the already-consumed declarator
      let initFirst: VarDeclarator = { name: binding.name, pattern: binding.pattern };
      if (this.isPunct("=")) {
        this.next();
        initFirst.init = this.parseAssignment();
      }
      const init: Stmt = { kind: "VarDecl", decl: (decl ?? "let") as "let", decls: [initFirst], line: tok.line };
      if (this.isPunct(";")) this.next();
      return this.parseForTail(init, tok.line);
    }

    let init: Stmt | undefined;
    if (!this.isPunct(";")) {
      init = { kind: "ExprStmt", expr: this.parseExpression(), line: this.peek().line };
      this.expectPunct(";");
    } else {
      this.next();
    }
    return this.parseForTail(init, tok.line);
  }

  /** after `for (init` — parse test/update/body */
  private parseForTail(init: Stmt | undefined, line: number): Stmt {
    let test: Expr | undefined;
    if (!this.isPunct(";")) test = this.parseExpression();
    this.expectPunct(";");
    let update: Expr | undefined;
    if (!this.isPunct(")")) update = this.parseExpression();
    this.expectPunct(")");
    const body = this.parseBody();
    return { kind: "For", init, test, update, body, line };
  }

  /** peek whether token at offset is `of` or `in` */
  private looksLikeOfIn(offset: number): boolean {
    const t = this.peek(offset);
    return t.type === "ident" && (t.value === "of" || t.value === "in");
  }

  parseSwitch(): Stmt {
    const tok = this.next();
    this.expectPunct("(");
    const discriminant = this.parseExpression();
    this.expectPunct(")");
    this.expectPunct("{");
    const cases: SwitchCase[] = [];
    while (!this.isPunct("}")) {
      const t = this.peek();
      if (this.isKeyword("case")) {
        this.next();
        const test = this.parseExpression();
        this.expectPunct(":");
        const body = this.parseCaseBody();
        cases.push({ test, body });
      } else if (this.isKeyword("default")) {
        this.next();
        this.expectPunct(":");
        const body = this.parseCaseBody();
        cases.push({ body });
      } else {
        throw new SyntaxErrorX(`Expected 'case' or 'default' in switch body`, t.line);
      }
    }
    this.expectPunct("}");
    return { kind: "Switch", discriminant, cases, line: tok.line };
  }

  /** statements until the next case/default/closing brace (no brace consumption) */
  private parseCaseBody(): Stmt[] {
    const stmts: Stmt[] = [];
    while (
      this.peek().type !== "eof" &&
      !this.isKeyword("case") &&
      !this.isKeyword("default") &&
      !this.isPunct("}")
    ) {
      if (this.isPunct(";")) {
        this.next();
        continue;
      }
      stmts.push(this.parseStatement());
    }
    return stmts;
  }

  parseTry(): Stmt {
    const tok = this.next();
    this.expectPunct("{");
    const body = this.parseStatements("}");
    let catchParam: string | undefined;
    let catchBody: Stmt[] | undefined;
    let finallyBody: Stmt[] | undefined;
    if (this.isKeyword("catch")) {
      this.next();
      if (this.isPunct("(")) {
        this.next();
        const t = this.peek();
        if (t.type !== "ident" || KEYWORDS.has(t.value)) {
          throw new SyntaxErrorX(`Expected an error variable name in catch clause`, t.line);
        }
        this.next();
        catchParam = t.value;
        this.expectPunct(")");
      }
      this.expectPunct("{");
      catchBody = this.parseStatements("}");
    }
    if (this.isKeyword("finally")) {
      this.next();
      this.expectPunct("{");
      finallyBody = this.parseStatements("}");
    }
    if (!catchBody && !finallyBody) {
      throw new SyntaxErrorX("try requires a catch or finally clause", tok.line);
    }
    return { kind: "Try", body, catchParam, catchBody, finallyBody, line: tok.line };
  }

  parseClass(): Stmt {
    const tok = this.next();
    const nameTok = this.peek();
    if (nameTok.type !== "ident" || KEYWORDS.has(nameTok.value)) {
      throw new SyntaxErrorX("Expected a class name", nameTok.line);
    }
    this.next();
    this.expectPunct("{");
    let ctor: FuncDecl | undefined;
    const methods: FuncDecl[] = [];
    while (!this.isPunct("}")) {
      const t = this.peek();
      if (t.type !== "ident" || KEYWORDS.has(t.value)) {
        throw new SyntaxErrorX(`Expected a method name in class body`, t.line);
      }
      this.next();
      const params = this.parseParamList();
      const body = this.parseBody();
      const fn: FuncDecl = { kind: "FuncDecl", name: t.value, params, body, line: t.line };
      if (t.value === "constructor") {
        ctor = fn;
      } else {
        methods.push(fn);
      }
    }
    this.expectPunct("}");
    return { kind: "ClassDecl", name: nameTok.value, ctor, methods, line: tok.line };
  }

  parseFuncDecl(): Stmt {
    const tok = this.next(); // function
    const nameTok = this.peek();
    if (nameTok.type !== "ident" || KEYWORDS.has(nameTok.value)) {
      throw new SyntaxErrorX("Expected a function name", nameTok.line);
    }
    this.next();
    const params = this.parseParamList();
    const body = this.parseBody();
    return { kind: "FuncDecl", name: nameTok.value, params, body, line: tok.line };
  }

  parseParamList(): string[] {
    this.expectPunct("(");
    const params: string[] = [];
    while (!this.isPunct(")")) {
      const p = this.peek();
      if (p.type !== "ident" || KEYWORDS.has(p.value)) {
        throw new SyntaxErrorX(`Expected a parameter name but found '${p.value || "end of input"}'`, p.line);
      }
      params.push(p.value);
      this.next();
      // default parameter values: accept and ignore (use default only if arg missing)
      if (this.isPunct("=")) {
        this.next();
        this.parseAssignment();
      }
      if (this.isPunct(",")) this.next();
    }
    this.expectPunct(")");
    return params;
  }

  parseBody(): Stmt[] {
    if (this.isPunct("{")) {
      this.next();
      return this.parseStatements("}");
    }
    // single statement body
    return [this.parseStatement()];
  }

  // --------------------------- expressions -------------------------------

  parseExpression(): Expr {
    return this.parseAssignment();
  }

  /** Detect `(params) =>` arrow: scan for matching paren and check next token. */
  private isArrowAhead(): boolean {
    // only when current token is "("
    let depth = 0;
    let offset = 0;
    while (true) {
      const t = this.peek(offset);
      if (t.type === "eof") return false;
      if (t.type === "punct") {
        if (t.value === "(") depth++;
        else if (t.value === ")") {
          depth--;
          if (depth === 0) {
            const nxt = this.peek(offset + 1);
            return nxt.type === "punct" && nxt.value === "=>";
          }
        }
      }
      offset++;
    }
  }

  parseAssignment(): Expr {
    // arrow functions: `x => ...` or `(a, b) => ...`
    const t0 = this.peek();
    if (
      t0.type === "ident" &&
      !KEYWORDS.has(t0.value) &&
      this.peek(1).type === "punct" &&
      this.peek(1).value === "=>"
    ) {
      this.next(); // ident
      this.next(); // =>
      return this.parseArrowBody([t0.value], t0.line);
    }
    if (t0.type === "punct" && t0.value === "(" && this.isArrowAhead()) {
      const line = t0.line;
      this.next(); // (
      const params: string[] = [];
      while (!this.isPunct(")")) {
        const p = this.peek();
        if (p.type !== "ident" || KEYWORDS.has(p.value)) {
          throw new SyntaxErrorX(`Expected a parameter name in arrow function`, p.line);
        }
        params.push(p.value);
        this.next();
        if (this.isPunct(",")) this.next();
      }
      this.expectPunct(")");
      this.expectPunct("=>");
      return this.parseArrowBody(params, line);
    }

    const left = this.parseTernary();
    const t = this.peek();
    if (t.type === "punct" && ASSIGN_OPS.includes(t.value)) {
      if (left.kind !== "Ident" && left.kind !== "Member") {
        throw new SyntaxErrorX("Invalid assignment target", t.line);
      }
      this.next();
      const value = this.parseAssignment();
      return { kind: "Assign", op: t.value, target: left, value, line: t.line };
    }
    return left;
  }

  parseArrowBody(params: string[], line: number): Expr {
    if (this.isPunct("{")) {
      const body = this.parseBody();
      return { kind: "ArrowFn", params, body, line };
    }
    const expr = this.parseAssignment();
    return { kind: "ArrowFn", params, body: expr, line };
  }

  parseTernary(): Expr {
    const test = this.parseNullish();
    if (this.isPunct("?")) {
      this.next();
      const cons = this.parseAssignment();
      this.expectPunct(":");
      const alt = this.parseAssignment();
      return { kind: "Ternary", test, cons, alt, line: this.peek().line };
    }
    return test;
  }

  parseNullish(): Expr {
    let left = this.parseOr();
    while (this.isPunct("??")) {
      const t = this.next();
      const right = this.parseOr();
      left = { kind: "Logical", op: "??", left, right, line: t.line };
    }
    return left;
  }

  parseOr(): Expr {
    let left = this.parseAnd();
    while (this.isPunct("||")) {
      const t = this.next();
      const right = this.parseAnd();
      left = { kind: "Logical", op: "||", left, right, line: t.line };
    }
    return left;
  }

  parseAnd(): Expr {
    let left = this.parseEquality();
    while (this.isPunct("&&")) {
      const t = this.next();
      const right = this.parseEquality();
      left = { kind: "Logical", op: "&&", left, right, line: t.line };
    }
    return left;
  }

  parseEquality(): Expr {
    let left = this.parseRelational();
    while (this.isPunct("==") || this.isPunct("===") || this.isPunct("!=") || this.isPunct("!==")) {
      const t = this.next();
      const right = this.parseRelational();
      left = { kind: "Binary", op: t.value, left, right, line: t.line };
    }
    return left;
  }

  parseRelational(): Expr {
    let left = this.parseAdditive();
    while (this.isPunct("<") || this.isPunct(">") || this.isPunct("<=") || this.isPunct(">=")) {
      const t = this.next();
      const right = this.parseAdditive();
      left = { kind: "Binary", op: t.value, left, right, line: t.line };
    }
    return left;
  }

  parseAdditive(): Expr {
    let left = this.parseMultiplicative();
    while (this.isPunct("+") || this.isPunct("-")) {
      const t = this.next();
      const right = this.parseMultiplicative();
      left = { kind: "Binary", op: t.value, left, right, line: t.line };
    }
    return left;
  }

  parseMultiplicative(): Expr {
    let left = this.parseUnary();
    while (this.isPunct("*") || this.isPunct("/") || this.isPunct("%") || this.isPunct("**")) {
      const t = this.next();
      const right = this.parseUnary();
      left = { kind: "Binary", op: t.value, left, right, line: t.line };
    }
    return left;
  }

  parseUnary(): Expr {
    const t = this.peek();
    if (t.type === "ident" && t.value === "typeof") {
      this.next();
      const arg = this.parseUnary();
      return { kind: "Unary", op: "typeof", arg, line: t.line };
    }
    if (t.type === "punct" && (t.value === "!" || t.value === "-" || t.value === "+")) {
      this.next();
      const arg = this.parseUnary();
      return { kind: "Unary", op: t.value, arg, line: t.line };
    }
    if (t.type === "punct" && (t.value === "++" || t.value === "--")) {
      this.next();
      const target = this.parseUnary();
      if (target.kind !== "Ident" && target.kind !== "Member") {
        throw new SyntaxErrorX(`Invalid target for ${t.value}`, t.line);
      }
      return { kind: "Update", op: t.value as "++" | "--", prefix: true, target, line: t.line };
    }
    if (t.type === "punct" && t.value === "...") {
      this.next();
      const arg = this.parseUnary();
      return { kind: "Spread", arg, line: t.line };
    }
    return this.parsePostfix();
  }

  parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (true) {
      if (this.isPunct(".")) {
        this.next();
        const propTok = this.peek();
        if (propTok.type !== "ident") {
          throw new SyntaxErrorX(`Expected a property name after '.'`, propTok.line);
        }
        this.next();
        expr = { kind: "Member", obj: expr, prop: propTok.value, computed: false, line: propTok.line };
      } else if (this.isPunct("?.")) {
        this.next();
        if (this.isPunct("[")) {
          const t = this.next();
          const index = this.parseExpression();
          this.expectPunct("]");
          expr = { kind: "Member", obj: expr, prop: "", computed: true, index, line: t.line, optional: true };
        } else {
          const propTok = this.peek();
          if (propTok.type !== "ident") {
            throw new SyntaxErrorX(`Expected a property name after '?.`, propTok.line);
          }
          this.next();
          expr = { kind: "Member", obj: expr, prop: propTok.value, computed: false, line: propTok.line, optional: true };
        }
      } else if (this.isPunct("[")) {
        const t = this.next();
        const index = this.parseExpression();
        this.expectPunct("]");
        expr = { kind: "Member", obj: expr, prop: "", computed: true, index, line: t.line };
      } else if (this.isPunct("(")) {
        const t = this.next();
        const args: Expr[] = [];
        while (!this.isPunct(")")) {
          if (this.isPunct("...")) {
            const sp = this.next();
            args.push({ kind: "Spread", arg: this.parseAssignment(), line: sp.line });
          } else {
            args.push(this.parseExpression());
          }
          if (this.isPunct(",")) this.next();
        }
        this.expectPunct(")");
        expr = { kind: "Call", callee: expr, args, line: t.line };
      } else if (this.isPunct("++") || this.isPunct("--")) {
        const t = this.next();
        if (expr.kind !== "Ident" && expr.kind !== "Member") {
          throw new SyntaxErrorX(`Invalid target for ${t.value}`, t.line);
        }
        expr = { kind: "Update", op: t.value as "++" | "--", prefix: false, target: expr, line: t.line };
      } else {
        break;
      }
    }
    return expr;
  }

  parsePrimary(): Expr {
    const t = this.peek();
    switch (t.type) {
      case "num": {
        this.next();
        return { kind: "Num", value: parseFloat(t.value), line: t.line };
      }
      case "str": {
        this.next();
        return { kind: "Str", value: t.value, line: t.line };
      }
      case "tmpl": {
        this.next();
        const parts: Array<string | Expr> = [];
        for (const part of t.parts ?? []) {
          if (typeof part === "string") parts.push(part);
          else {
            // re-parse the pre-tokenized expression
            const sub = new Parser([...part, { type: "eof", value: "", line: t.line, col: 0 }]);
            parts.push(sub.parseExpression());
          }
        }
        return { kind: "Template", parts, line: t.line };
      }
      case "ident": {
        if (t.value === "true" || t.value === "false") {
          this.next();
          return { kind: "Bool", value: t.value === "true", line: t.line };
        }
        if (t.value === "null") {
          this.next();
          return { kind: "Null", line: t.line };
        }
        if (t.value === "undefined") {
          this.next();
          return { kind: "Undef", line: t.line };
        }
        if (t.value === "this") {
          this.next();
          return { kind: "This", line: t.line };
        }
        if (t.value === "new") {
          this.next();
          // callee: identifier with member access only — no call args here
          let callee: Expr;
          const base = this.peek();
          if (base.type !== "ident" || KEYWORDS.has(base.value)) {
            throw new SyntaxErrorX(`Expected a class name after 'new'`, base.line);
          }
          this.next();
          callee = { kind: "Ident", name: base.value, line: base.line };
          while (this.isPunct(".") || this.isPunct("?.") || this.isPunct("[")) {
            if (this.isPunct("[")) {
              this.next();
              const index = this.parseExpression();
              this.expectPunct("]");
              callee = { kind: "Member", obj: callee, prop: "", computed: true, index, line: base.line };
            } else {
              this.next();
              const propTok = this.peek();
              if (propTok.type !== "ident") {
                throw new SyntaxErrorX(`Expected a property name after '.'`, propTok.line);
              }
              this.next();
              callee = { kind: "Member", obj: callee, prop: propTok.value, computed: false, line: propTok.line };
            }
          }
          let args: Expr[] = [];
          if (this.isPunct("(")) {
            this.next();
            while (!this.isPunct(")")) {
              if (this.isPunct("...")) {
                const sp = this.next();
                args.push({ kind: "Spread", arg: this.parseAssignment(), line: sp.line });
              } else {
                args.push(this.parseExpression());
              }
              if (this.isPunct(",")) this.next();
            }
            this.expectPunct(")");
          }
          return { kind: "New", callee, args, line: t.line };
        }
        if (t.value === "function") {
          // function expression (possibly anonymous)
          this.next();
          let name: string | undefined;
          if (this.peek().type === "ident" && !KEYWORDS.has(this.peek().value)) {
            name = this.next().value;
          }
          const params = this.parseParamList();
          const body = this.parseBody();
          return { kind: "FnExpr", name, params, body, line: t.line };
        }
        if (KEYWORDS.has(t.value)) {
          throw new SyntaxErrorX(`Unexpected keyword '${t.value}'`, t.line);
        }
        this.next();
        return { kind: "Ident", name: t.value, line: t.line };
      }
      case "punct": {
        if (t.value === "(") {
          this.next();
          const inner = this.parseExpression();
          this.expectPunct(")");
          return inner;
        }
        if (t.value === "[") {
          this.next();
          const items: Expr[] = [];
          while (!this.isPunct("]")) {
            if (this.isPunct("...")) {
              const sp = this.next();
              items.push({ kind: "Spread", arg: this.parseAssignment(), line: sp.line });
            } else {
              items.push(this.parseExpression());
            }
            if (this.isPunct(",")) this.next();
          }
          this.expectPunct("]");
          return { kind: "ArrayLit", items, line: t.line };
        }
        if (t.value === "{") {
          this.next();
          const props: ObjectProp[] = [];
          while (!this.isPunct("}")) {
            const keyTok = this.peek();
            if (keyTok.type === "str") {
              this.next();
              props.push({ key: keyTok.value, value: this.parseObjectValue() });
            } else if (keyTok.type === "ident" && !KEYWORDS.has(keyTok.value)) {
              this.next();
              if (this.isPunct(":")) {
                props.push({ key: keyTok.value, value: this.parseObjectValue() });
              } else {
                // shorthand: { name } / { add } — also object method shorthand { m() {} }
                if (this.isPunct("(")) {
                  const params = this.parseParamList();
                  const body = this.parseBody();
                  props.push({
                    key: keyTok.value,
                    value: { kind: "FnExpr", name: keyTok.value, params, body, line: keyTok.line },
                  });
                } else {
                  props.push({
                    key: keyTok.value,
                    value: { kind: "Ident", name: keyTok.value, line: keyTok.line },
                  });
                }
              }
            } else if (keyTok.type === "punct" && keyTok.value === "[") {
              // computed key: { [expr]: value }
              this.next();
              const computed = this.parseExpression();
              this.expectPunct("]");
              props.push({ key: "", computed, value: this.parseObjectValue() });
            } else {
              throw new SyntaxErrorX(`Unexpected token '${keyTok.value}' in object literal`, keyTok.line);
            }
            if (this.isPunct(",")) this.next();
          }
          this.expectPunct("}");
          return { kind: "ObjectLit", props, line: t.line };
        }
        break;
      }
      case "eof":
        throw new SyntaxErrorX("Unexpected end of input", t.line);
    }
    throw new SyntaxErrorX(`Unexpected token '${t.value}'`, t.line);
  }

  /** parse `: value` after an object key */
  private parseObjectValue(): Expr {
    this.expectPunct(":");
    return this.parseAssignment();
  }
}

export function parseCode(src: string): Program {
  return new Parser(tokenize(src)).parseProgram();
}

// Shared AST-node source printer for labels / descriptions
export function exprSrc(e: Expr | undefined): string {
  if (!e) return "";
  switch (e.kind) {
    case "Num":
      return String(e.value);
    case "Str":
      return `"${e.value}"`;
    case "Bool":
      return String(e.value);
    case "Null":
      return "null";
    case "Undef":
      return "undefined";
    case "Ident":
      return e.name;
    case "This":
      return "this";
    case "Unary":
      return `${e.op}${exprSrc(e.arg)}`;
    case "Binary":
      return `${exprSrc(e.left)} ${e.op} ${exprSrc(e.right)}`;
    case "Logical":
      return `${exprSrc(e.left)} ${e.op} ${exprSrc(e.right)}`;
    case "Assign":
      return `${exprSrc(e.target)} ${e.op} ${exprSrc(e.value)}`;
    case "Ternary":
      return `${exprSrc(e.test)} ? ${exprSrc(e.cons)} : ${exprSrc(e.alt)}`;
    case "Call":
      return `${exprSrc(e.callee)}(${e.args.map((a) => exprSrc(a)).join(", ")})`;
    case "New":
      return `new ${exprSrc(e.callee)}(${e.args.map((a) => exprSrc(a)).join(", ")})`;
    case "Member":
      return e.computed ? `${exprSrc(e.obj)}[${exprSrc(e.index)}]` : `${exprSrc(e.obj)}${e.optional ? "?." : "."}${e.prop}`;
    case "ArrayLit":
      return `[${e.items.map((it) => exprSrc(it)).join(", ")}]`;
    case "ObjectLit":
      return `{ ${e.props.map((p) => (p.computed ? `[${exprSrc(p.computed)}]: ${exprSrc(p.value)}` : `${p.key}: ${exprSrc(p.value)}`)).join(", ")} }`;
    case "Spread":
      return `...${exprSrc(e.arg)}`;
    case "Update":
      return e.prefix ? `${e.op}${exprSrc(e.target)}` : `${exprSrc(e.target)}${e.op}`;
    case "Template":
      return "`" + e.parts.map((p) => (typeof p === "string" ? p : `\${${exprSrc(p)}}`)).join("") + "`";
    case "ArrowFn":
      return `(${e.params.join(", ")}) => ${Array.isArray(e.body) ? "{ ... }" : exprSrc(e.body)}`;
    case "FnExpr":
      return `function ${e.name ?? ""}(${e.params.join(", ")})`;
  }
}

function patternSrc(p: BindingPattern): string {
  return p.kind === "array"
    ? `[${p.entries.map((e2) => e2.name).join(", ")}]`
    : `{ ${p.entries.map((e2) => (e2.prop ? `${e2.prop}: ${e2.name}` : e2.name)).join(", ")} }`;
}

export function declaratorSrc(d: VarDeclarator): string {
  const target = d.pattern ? patternSrc(d.pattern) : d.name ?? "";
  return `${target}${d.init ? ` = ${exprSrc(d.init)}` : ""}`;
}

export function stmtSrc(s: Stmt): string {
  switch (s.kind) {
    case "VarDecl":
      return `${s.decl} ${s.decls.map(declaratorSrc).join(", ")}`;
    case "ExprStmt":
      return exprSrc(s.expr);
    case "Block":
      return "{ ... }";
    case "If":
      return `if (${exprSrc(s.test)})`;
    case "While":
      return `while (${exprSrc(s.test)})`;
    case "DoWhile":
      return `do ... while (${exprSrc(s.test)})`;
    case "For":
      return `for (${s.init ? stmtSrc(s.init).replace(/;$/, "") : ""}; ${exprSrc(s.test)}; ${exprSrc(s.update)})`;
    case "ForOf":
      return `for (${s.decl ?? ""} ${typeof s.pattern === "string" ? s.pattern : patternSrc(s.pattern)} of ${exprSrc(s.iterable)})`;
    case "ForIn":
      return `for (${s.decl ?? ""} ${typeof s.pattern === "string" ? s.pattern : patternSrc(s.pattern)} in ${exprSrc(s.object)})`;
    case "Switch":
      return `switch (${exprSrc(s.discriminant)})`;
    case "Try":
      return "try";
    case "Throw":
      return `throw ${exprSrc(s.expr)}`;
    case "Break":
      return "break";
    case "Continue":
      return "continue";
    case "Return":
      return `return${s.value ? ` ${exprSrc(s.value)}` : ""}`;
    case "FuncDecl":
      return `function ${s.name}(${s.params.join(", ")})`;
    case "ClassDecl":
      return `class ${s.name}`;
  }
}
