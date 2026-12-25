// ---------------------------------------------------------------------------
// Language auto-detection: score-based heuristics that guess the programming
// language of the editor's contents. Runs fully client-side, no AI needed.
// ---------------------------------------------------------------------------

import { Language } from "./samples";

export interface DetectResult {
  language: Language;
  /** 0..1 — how dominant the winning language's score is over the runner-up */
  confidence: number;
  scores: Partial<Record<Language, number>>;
}

interface Rule {
  re: RegExp;
  weight: number;
}

// Ordered from strongest to weakest signal per language.
// "g" flag + lastIndex-free usage: we always construct fresh regexes via
// matchAll, so rules are safe to reuse.
const RULES: Record<Language, Rule[]> = {
  sql: [
    { re: /\bselect\b[\s\S]*?\bfrom\b/gi, weight: 15 },
    { re: /\binsert\s+into\b/gi, weight: 15 },
    { re: /\bcreate\s+table\b/gi, weight: 15 },
    { re: /\bupdate\s+\w+\s+set\b/gi, weight: 15 },
    { re: /\bdelete\s+from\b/gi, weight: 15 },
    { re: /\bdrop\s+table\b/gi, weight: 15 },
    { re: /\bwhere\b/gi, weight: 5 },
    { re: /\border\s+by\b|\bgroup\s+by\b|\blimit\s+\d|\bcount\s*\(|\bvalues\s*\(/gi, weight: 5 },
  ],
  java: [
    { re: /public\s+static\s+void\s+main/g, weight: 20 },
    { re: /System\.out\.print(ln)?/g, weight: 10 },
    { re: /\bimport\s+java(x)?\./g, weight: 10 },
    { re: /\bpublic\s+(final\s+)?class\b/g, weight: 10 },
    { re: /String\[\]\s+\w+/g, weight: 6 },
    { re: /\bprivate\s+(static\s+)?\w/g, weight: 3 },
    { re: /\bpublic\s+\w+\s+\w+\s*\(/g, weight: 3 },
    { re: /\bfinal\s+\w+\s+\w+\s*=/g, weight: 2 },
    { re: /\bnew\s+\w+\s*(\(|\[)/g, weight: 1 },
  ],
  go: [
    { re: /\bpackage\s+main\b/g, weight: 20 },
    { re: /fmt\.\w+/g, weight: 8 },
    { re: /\bimport\s+\(?"/g, weight: 8 },
    { re: /:=/g, weight: 5 },
    { re: /\bfunc\s+\w*\s*\(/g, weight: 4 },
    { re: /\berr\s*!=\s*nil\b/g, weight: 6 },
    { re: /\brange\s+\w+/g, weight: 3 },
  ],
  ruby: [
    { re: /\bputs\b/g, weight: 10 },
    { re: /\bdef\s+\w+.*\n[\s\S]*?\n\s*end\b/g, weight: 8 },
    { re: /\brequire(\s+_relative)?\s+['"]/g, weight: 8 },
    { re: /\.each\b|\bmap\s*\{|\bselect\s*\{|\btimes\b\s*\{/g, weight: 4 },
    { re: /\|\s*\w+(\s*,\s*\w+)?\s*\|/g, weight: 3 },
    { re: /#\{\s*\w[^}]*\}/g, weight: 5 },
    { re: /^\s*end\s*$/gm, weight: 4 },
    { re: /\battr_(accessor|reader|writer)\b/g, weight: 8 },
  ],
  cpp: [
    { re: /#include\s*[<"]/g, weight: 15 },
    { re: /std::/g, weight: 8 },
    { re: /cout\s*<</g, weight: 10 },
    { re: /cin\s*>>/g, weight: 8 },
    { re: /\bendl\b/g, weight: 5 },
    { re: /\busing\s+namespace\b/g, weight: 8 },
    { re: /\bvector\s*<|\bint\s+main\s*\(/g, weight: 5 },
    { re: /\b(int|char|double|float|bool)\s+\w+\s*\[/g, weight: 2 },
  ],
  python: [
    { re: /^\s*def\s+\w+\s*\(.*\)\s*:/gm, weight: 10 },
    { re: /\belif\b/g, weight: 8 },
    { re: /\bprint\s*\(/g, weight: 4 },
    { re: /\brange\s*\(/g, weight: 5 },
    { re: /\bimport\s+\w+|\bfrom\s+\w+\s+import\b/g, weight: 3 },
    { re: /f["'][^"']*\{/g, weight: 6 },
    { re: /\bTrue\b|\bFalse\b|\bNone\b/g, weight: 4 },
    { re: /^\s{4,}\S/gm, weight: 1 },
    { re: /\bself\./g, weight: 6 },
    { re: /\blen\s*\(/g, weight: 3 },
    { re: /\bappend\s*\(/g, weight: 3 },
  ],
  javascript: [
    { re: /console\.log/g, weight: 10 },
    { re: /\b(function\s+\w+\s*\(|=>)/g, weight: 6 },
    { re: /\b(let|const|var)\s+\w+/g, weight: 4 },
    { re: /===|!==/g, weight: 4 },
    { re: /\bdocument\.|\bwindow\.|\bMath\.(floor|max|min|random|round)\b/g, weight: 5 },
    { re: /\bnew\s+(Promise|Array|Map|Set)\b/g, weight: 5 },
    { re: /\.push\s*\(|\.shift\s*\(|\.slice\s*\(|\.join\s*\(/g, weight: 2 },
    { re: /`[^`]*\$\{/g, weight: 4 },
  ],
  typescript: [
    { re: /:\s*(string|number|boolean|any|void|null|undefined|unknown|never)\b/g, weight: 12 },
    { re: /\binterface\s+\w+/g, weight: 12 },
    { re: /\btype\s+\w+\s*=/g, weight: 10 },
    { re: /\benum\s+\w+/g, weight: 10 },
    { re: /\bas\s+\w+\b/g, weight: 6 },
    { re: /<\w+>\s*\(/g, weight: 6 },
    { re: /\breadonly\b/g, weight: 4 },
    { re: /\b(public|private|protected)\s+\w+/g, weight: 4 },
    { re: /:\s*\w+\[\]\b/g, weight: 5 },
  ],
};

// Negative signals: their presence suppresses a language's score.
const EXCLUDES: Partial<Record<Language, Rule[]>> = {
  java: [{ re: /#include|cout\s*<</g, weight: -50 }, { re: /\bpackage\s+main\b/g, weight: -50 }, { re: /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bcreate\s+table\b|\bdelete\s+from\b/gi, weight: -60 }],
  javascript: [{ re: /#include|cout\s*<<|System\.out\.print/g, weight: -50 }, { re: /^\s*def\s+\w+/gm, weight: -15 }, { re: /:\s*(string|number|boolean|any|void|null|undefined|unknown|never)\b/g, weight: -20 }, { re: /\binterface\s+\w+|\benum\s+\w+|\btype\s+\w+\s*=/g, weight: -25 }, { re: /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bcreate\s+table\b|\bdelete\s+from\b/gi, weight: -60 }],
  python: [
    { re: /#include|cout\s*<<|System\.out\.print|fmt\.\w+|\bpackage\s+main\b/g, weight: -50 },
    { re: /\{[\s\S]*\}\s*;?\s*$/gm, weight: -2 },
    { re: /:\s*(string|number|boolean|any|void|null|undefined|unknown|never)\b/g, weight: -20 },
    { re: /\binterface\s+\w+|\benum\s+\w+|\btype\s+\w+\s*=/g, weight: -25 },
    { re: /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bcreate\s+table\b|\bdelete\s+from\b/gi, weight: -60 },
  ],
  typescript: [
    { re: /#include|cout\s*<<|System\.out\.print|fmt\.\w+|\bpackage\s+main\b/g, weight: -50 },
    { re: /^\s*def\s+\w+/gm, weight: -20 },
    { re: /\bputs\b|\bend\s*$/gm, weight: -15 },
    { re: /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bcreate\s+table\b|\bdelete\s+from\b/gi, weight: -60 },
  ],
  cpp: [{ re: /\bputs\b/g, weight: -10 }, { re: /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bcreate\s+table\b|\bdelete\s+from\b/gi, weight: -60 }],
  go: [{ re: /#include|System\.out\.print/g, weight: -30 }, { re: /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bcreate\s+table\b|\bdelete\s+from\b/gi, weight: -60 }],
  ruby: [{ re: /#include|cout\s*<<|System\.out\.print|fmt\.\w+/g, weight: -50 }, { re: /;\s*$/gm, weight: -3 }, { re: /\bselect\b[\s\S]*?\bfrom\b|\binsert\s+into\b|\bcreate\s+table\b|\bdelete\s+from\b/gi, weight: -60 }],
};

export function detectLanguage(code: string): DetectResult {
  const empty: DetectResult = { language: "javascript", confidence: 0, scores: {} };
  if (!code || code.trim().length < 3) return empty;

  const scores: Partial<Record<Language, number>> = {};
  for (const lang of Object.keys(RULES) as Language[]) {
    let score = 0;
    for (const rule of RULES[lang]) {
      const hits = [...code.matchAll(rule.re)].length;
      // diminishing returns so one repeated keyword doesn't dominate
      score += rule.weight * Math.min(hits, 5) ** 0.7;
    }
    for (const neg of EXCLUDES[lang] ?? []) {
      if (neg.re.test(code)) score += neg.weight;
    }
    scores[lang] = Math.max(0, score);
  }

  const sorted = (Object.entries(scores) as [Language, number][]).sort((a, b) => b[1] - a[1]);
  const [top, topScore] = sorted[0];
  if (topScore <= 0) return { ...empty, scores };

  const runnerUp = sorted[1]?.[1] ?? 0;
  const confidence = runnerUp > 0 ? Math.min(1, (topScore - runnerUp) / topScore) : 1;

  return { language: top, confidence: Math.round(confidence * 100) / 100, scores };
}

/** Confidence bucket used for UI messaging. */
export function confidenceLabel(confidence: number): string {
  if (confidence >= 0.75) return "very high";
  if (confidence >= 0.5) return "high";
  if (confidence >= 0.25) return "medium";
  return "low";
}
