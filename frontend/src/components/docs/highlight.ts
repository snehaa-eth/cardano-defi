/**
 * A small TypeScript / shell highlighter for the docs' code samples: comments, strings, numbers, keywords, types and
 * calls. Enough for short snippets, with no dependency; it is not a parser.
 */

export type Token = { text: string; kind?: "comment" | "string" | "number" | "keyword" | "type" | "call" | "prompt" };

const KEYWORDS = new Set([
  "import", "from", "export", "const", "let", "await", "async", "new", "return", "if", "else", "for", "of", "throw",
  "try", "catch", "type", "typeof", "true", "false", "null", "undefined", "function",
]);

const TS = /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d[\d_]*(?:\.\d+)?n?\b)|([A-Za-z_$][\w$]*)/g;

export function highlight(code: string, lang: "ts" | "sh" = "ts"): Token[] {
  if (lang === "sh") {
    return code.split(/(^\$ |#[^\n]*)/m).filter(Boolean).map((text) =>
      text === "$ " ? { text, kind: "prompt" } : text.startsWith("#") ? { text, kind: "comment" } : { text },
    );
  }
  const out: Token[] = [];
  let last = 0;
  for (const m of code.matchAll(TS)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: code.slice(last, i) });
    const [text, comment, string, number, word] = m;
    if (comment) out.push({ text, kind: "comment" });
    else if (string) out.push({ text, kind: "string" });
    else if (number) out.push({ text, kind: "number" });
    else if (word && KEYWORDS.has(word)) out.push({ text, kind: "keyword" });
    else if (word && /^[A-Z]/.test(word)) out.push({ text, kind: "type" });
    else if (word && code[i + word.length] === "(") out.push({ text, kind: "call" });
    else out.push({ text });
    last = i + text.length;
  }
  if (last < code.length) out.push({ text: code.slice(last) });
  return out;
}
