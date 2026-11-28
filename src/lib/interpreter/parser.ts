// ---------------------------------------------------------------------------
// Lexer + Parser for a JavaScript subset used by the Code Visualizer
// Supports: let/const/var, arithmetic & logic ops, if/else, while, for,
// break/continue, functions (recursion), arrays (push/pop/length/index),
// console.log, Math.* helpers, ternary, compound assignment, ++/--
// ---------------------------------------------------------------------------

export interface Token {
  type: "num" | "str" | "ident" | "punct" | "eof";
  value: string;
  line: number;
  col: number;
}

const KEYWORDS = new Set([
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

  const push = (type: Token["type"], value: string, col: number) => {
    tokens.push({ type, value, line, col });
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

    // strings
    if (c === '"' || c === "'" || c === "`") {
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
          const map: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', "`": "`" };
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
    const two = src.slice(i, i + 2);
    if (three === "===" || three === "!==" || three === "**=") {
      push("punct", three, col);
      i += 3;
      continue;
    }
    const ops2 = ["==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "%=", "++", "--"];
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
  | { kind: "Unary"; op: string; arg: Expr; line: number }
  | { kind: "Binary"; op: string; left: Expr; right: Expr; line: number }
  | { kind: "Logical"; op: "&&" | "||"; left: Expr; right: Expr; line: number }
  | { kind: "Assign"; op: string; target: Expr; value: Expr; line: number }
  | { kind: "Ternary"; test: Expr; cons: Expr; alt: Expr; line: number }
  | { kind: "Call"; callee: Expr; args: Expr[]; line: number }
  | { kind: "Member"; obj: Expr; prop: string; computed: boolean; index?: Expr; line: number }
  | { kind: "ArrayLit"; items: Expr[]; line: number }
  | { kind: "Update"; op: "++" | "--"; prefix: boolean; target: Expr; line: number };

export type Stmt =
  | { kind: "VarDecl"; decl: "let" | "const" | "var"; name: string; init?: Expr; line: number }
  | { kind: "ExprStmt"; expr: Expr; line: number }
  | { kind: "If"; test: Expr; cons: Stmt[]; alt?: Stmt[]; line: number }
  | { kind: "While"; test: Expr; body: Stmt[]; line: number }
  | { kind: "For"; init?: Stmt; test?: Expr; update?: Expr; body: Stmt[]; line: number }
  | { kind: "Break"; line: number }
  | { kind: "Continue"; line: number }
  | { kind: "Return"; value?: Expr; line: number }
  | { kind: "FuncDecl"; name: string; params: string[]; body: Stmt[]; line: number };

export interface Program {
  body: Stmt[];
}

// ----------------------------- Parser ------------------------------------

const ASSIGN_OPS = ["=", "+=", "-=", "*=", "/=", "%=", "**="];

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
        case "for":
          return this.parseFor();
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

    // expression statement
    const expr = this.parseExpression();
    this.eatSemi();
    return { kind: "ExprStmt", expr, line: t.line };
  }

  eatSemi() {
    if (this.isPunct(";")) this.next();
  }

  parseVarDecl(): Stmt {
    const kw = this.next();
    const nameTok = this.peek();
    if (nameTok.type !== "ident" || KEYWORDS.has(nameTok.value)) {
      throw new SyntaxErrorX(`Expected a variable name after '${kw.value}'`, nameTok.line);
    }
    this.next();
    let init: Expr | undefined;
    if (this.isPunct("=")) {
      this.next();
      init = this.parseExpression();
    }
    this.eatSemi();
    return { kind: "VarDecl", decl: kw.value as "let" | "const" | "var", name: nameTok.value, init, line: kw.line };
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

  parseFor(): Stmt {
    const tok = this.next();
    this.expectPunct("(");
    let init: Stmt | undefined;
    if (!this.isPunct(";")) {
      if (this.isKeyword("let") || this.isKeyword("const") || this.isKeyword("var")) {
        init = this.parseVarDecl();
        if (this.isPunct(";")) this.next();
      } else {
        init = { kind: "ExprStmt", expr: this.parseExpression(), line: this.peek().line };
        this.expectPunct(";");
      }
    } else {
      this.next();
    }
    let test: Expr | undefined;
    if (!this.isPunct(";")) test = this.parseExpression();
    this.expectPunct(";");
    let update: Expr | undefined;
    if (!this.isPunct(")")) update = this.parseExpression();
    this.expectPunct(")");
    const body = this.parseBody();
    return { kind: "For", init, test, update, body, line: tok.line };
  }

  parseFuncDecl(): Stmt {
    const tok = this.next(); // function
    const nameTok = this.peek();
    if (nameTok.type !== "ident" || KEYWORDS.has(nameTok.value)) {
      throw new SyntaxErrorX("Expected a function name", nameTok.line);
    }
    this.next();
    this.expectPunct("(");
    const params: string[] = [];
    while (!this.isPunct(")")) {
      const p = this.peek();
      if (p.type !== "ident" || KEYWORDS.has(p.value)) {
        throw new SyntaxErrorX(`Expected a parameter name but found '${p.value || "end of input"}'`, p.line);
      }
      params.push(p.value);
      this.next();
      if (this.isPunct(",")) this.next();
    }
    this.expectPunct(")");
    const body = this.parseBody();
    return { kind: "FuncDecl", name: nameTok.value, params, body, line: tok.line };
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

  parseAssignment(): Expr {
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

  parseTernary(): Expr {
    const test = this.parseOr();
    if (this.isPunct("?")) {
      this.next();
      const cons = this.parseAssignment();
      this.expectPunct(":");
      const alt = this.parseAssignment();
      return { kind: "Ternary", test, cons, alt, line: this.peek().line };
    }
    return test;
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
      } else if (this.isPunct("[")) {
        const t = this.next();
        const index = this.parseExpression();
        this.expectPunct("]");
        expr = { kind: "Member", obj: expr, prop: "", computed: true, index, line: t.line };
      } else if (this.isPunct("(")) {
        const t = this.next();
        const args: Expr[] = [];
        while (!this.isPunct(")")) {
          args.push(this.parseExpression());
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
            items.push(this.parseExpression());
            if (this.isPunct(",")) this.next();
          }
          this.expectPunct("]");
          return { kind: "ArrayLit", items, line: t.line };
        }
        break;
      }
      case "eof":
        throw new SyntaxErrorX("Unexpected end of input", t.line);
    }
    throw new SyntaxErrorX(`Unexpected token '${t.value}'`, t.line);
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
    case "Member":
      return e.computed ? `${exprSrc(e.obj)}[${exprSrc(e.index)}]` : `${exprSrc(e.obj)}.${e.prop}`;
    case "ArrayLit":
      return `[${e.items.map((it) => exprSrc(it)).join(", ")}]`;
    case "Update":
      return e.prefix ? `${e.op}${exprSrc(e.target)}` : `${exprSrc(e.target)}${e.op}`;
  }
}

export function stmtSrc(s: Stmt): string {
  switch (s.kind) {
    case "VarDecl":
      return `${s.decl} ${s.name}${s.init ? ` = ${exprSrc(s.init)}` : ""}`;
    case "ExprStmt":
      return exprSrc(s.expr);
    case "If":
      return `if (${exprSrc(s.test)})`;
    case "While":
      return `while (${exprSrc(s.test)})`;
    case "For":
      return `for (${s.init ? stmtSrc(s.init).replace(/;$/, "") : ""}; ${exprSrc(s.test)}; ${exprSrc(s.update)})`;
    case "Break":
      return "break";
    case "Continue":
      return "continue";
    case "Return":
      return `return${s.value ? ` ${exprSrc(s.value)}` : ""}`;
    case "FuncDecl":
      return `function ${s.name}(${s.params.join(", ")})`;
  }
}
