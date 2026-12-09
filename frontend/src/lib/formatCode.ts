/**
 * Display-only pretty-printer for install snippets: expands long objects/arrays
 * one property per line, one statement per line, <script> tags split per
 * attribute when long, JS inside scripts indented 2 spaces. String/comment/
 * regex contents are never touched. Not a JS parser — heuristics tuned for
 * the generated snippets in lib/analytics.ts.
 */

type Tok = { text: string; kind: "word" | "num" | "str" | "regex" | "comment" | "html" | "punct" };

const PUNCTS = ["...", "===", "!==", "?.", "??", "=>", "++", "--", "+=", "-=", "*=", "/=", "%=", "==", "!=", "<=", ">=", "&&", "||"];
const BINARY = new Set(["=", "+", "-", "*", "/", "%", "&&", "||", "==", "===", "!=", "!==", "<", ">", "<=", ">=", "+=", "-=", "*=", "/=", "%=", "??", "&", "|", "^"]);
const SPACE_AFTER_WORD = new Set(["return", "typeof", "case", "delete", "void", "new", "await", "yield", "throw", "in", "instanceof", "else", "do"]);
const CONTROL = new Set(["if", "for", "while", "switch", "catch", "with"]);
const JOIN_AFTER_BRACE = new Set(["else", "catch", "finally", "while"]);

function tokenize(code: string): Tok[] {
  const toks: Tok[] = [];
  const push = (text: string, kind: Tok["kind"]) => toks.push({ text, kind });
  let i = 0;
  const regexAllowed = () => {
    const p = toks[toks.length - 1];
    if (!p) return true;
    if (p.kind === "word") return SPACE_AFTER_WORD.has(p.text) || CONTROL.has(p.text) || p.text === "return";
    if (p.kind === "punct") return ![")", "]", "}", "++", "--"].includes(p.text);
    return false;
  };
  while (i < code.length) {
    const c = code[i];
    if (/\s/.test(c)) { i++; continue; }
    if (code.startsWith("<!--", i)) { const e = code.indexOf("-->", i + 4); const end = e < 0 ? code.length : e + 3; push(code.slice(i, end), "html"); i = end; continue; }
    if (code.startsWith("<script", i) || code.startsWith("</script", i)) {
      let j = i + 1; let q = "";
      while (j < code.length) { const ch = code[j]; if (q) { if (ch === q) q = ""; } else if (ch === '"' || ch === "'") q = ch; else if (ch === ">") break; j++; }
      push(code.slice(i, j + 1), "html"); i = j + 1; continue;
    }
    if (code.startsWith("//", i)) { const e = code.indexOf("\n", i); const end = e < 0 ? code.length : e; push(code.slice(i, end).trimEnd(), "comment"); i = end; continue; }
    if (code.startsWith("/*", i)) { const e = code.indexOf("*/", i + 2); const end = e < 0 ? code.length : e + 2; push(code.slice(i, end), "comment"); i = end; continue; }
    if (c === "'" || c === '"' || c === "`") {
      let j = i + 1;
      while (j < code.length) { if (code[j] === "\\") { j += 2; continue; } if (code[j] === c) break; j++; }
      push(code.slice(i, j + 1), "str"); i = j + 1; continue;
    }
    if (c === "/" && regexAllowed()) {
      let j = i + 1; let inClass = false; let ok = false;
      while (j < code.length && code[j] !== "\n") {
        const ch = code[j];
        if (ch === "\\") { j += 2; continue; }
        if (ch === "[") inClass = true; else if (ch === "]") inClass = false;
        else if (ch === "/" && !inClass) { ok = true; break; }
        j++;
      }
      if (ok) { j++; while (j < code.length && /[a-z]/i.test(code[j])) j++; push(code.slice(i, j), "regex"); i = j; continue; }
    }
    if (/[0-9]/.test(c)) { let j = i + 1; while (j < code.length && /[\w.]/.test(code[j])) j++; push(code.slice(i, j), "num"); i = j; continue; }
    if (/[A-Za-z_$]/.test(c)) { let j = i + 1; while (j < code.length && /[\w$]/.test(code[j])) j++; push(code.slice(i, j), "word"); i = j; continue; }
    const multi = PUNCTS.find((p) => code.startsWith(p, i));
    if (multi) { push(multi, "punct"); i += multi.length; continue; }
    push(c, "punct"); i++;
  }
  return toks;
}

interface Frame { ch: string; expand: boolean; block: boolean; isFor: boolean }

export function formatCode(code: string): string {
  const toks = tokenize(code);
  const match = new Map<number, number>();
  const stack: number[] = [];
  toks.forEach((t, idx) => {
    if (t.kind !== "punct") return;
    if ("([{".includes(t.text)) stack.push(idx);
    else if (")]}".includes(t.text)) { const o = stack.pop(); if (o !== undefined) { match.set(o, idx); match.set(idx, o); } }
  });
  const prevSig = (idx: number) => (idx > 0 ? toks[idx - 1] : null);
  const segLen = (open: number) => { const close = match.get(open) ?? toks.length; let n = 0; for (let j = open + 1; j < close; j++) { n += toks[j].text.length + 1; if (n > 200) break; } return n; };
  const segHas = (open: number, pred: (j: number) => boolean) => { const close = match.get(open) ?? toks.length; for (let j = open + 1; j < close; j++) if (pred(j)) return true; return false; };
  const isBlockBrace = (idx: number) => {
    const p = prevSig(idx);
    if (!p) return true;
    if (p.kind === "punct") return [")", ";", "{", "}", "=>"].includes(p.text);
    return p.kind === "word" && ["else", "try", "finally", "do"].includes(p.text);
  };
  const expandOf = new Map<number, boolean>();
  toks.forEach((t, idx) => {
    if (t.kind !== "punct") return;
    const hasComment = segHas(idx, (j) => toks[j].kind === "comment");
    if (t.text === "{") expandOf.set(idx, segHas(idx, () => false) === false && segLen(idx) > 0 && (isBlockBrace(idx) || segLen(idx) > 56 || hasComment));
    else if (t.text === "[") expandOf.set(idx, segLen(idx) > 56 || hasComment);
    else if (t.text === "(") {
      const p = prevSig(idx);
      const control = !!p && p.kind === "word" && CONTROL.has(p.text);
      const hasBlock = segHas(idx, (j) => toks[j].text === "{" && isBlockBrace(j));
      expandOf.set(idx, !control && segLen(idx) > 72 && !hasBlock && segLen(idx) > 0);
    }
  });
  // Parens: let an expanded inner object/array do the breaking instead of
  // also breaking every argument onto its own line.
  toks.forEach((t, idx) => {
    if (t.text === "(" && expandOf.get(idx)) {
      const childExpands = segHas(idx, (j) => expandOf.get(j) === true);
      if (childExpands) expandOf.set(idx, false);
    }
  });
  // ternary colons (same-bracket-depth `?` still open)
  const ternaryColon = new Set<number>();
  const depthQ: number[] = [0];
  toks.forEach((t, idx) => {
    if (t.kind !== "punct") return;
    if ("([{".includes(t.text)) depthQ.push(0);
    else if (")]}".includes(t.text)) depthQ.pop();
    else if (t.text === "?") depthQ[depthQ.length - 1]++;
    else if (t.text === ":" && depthQ[depthQ.length - 1] > 0) { depthQ[depthQ.length - 1]--; ternaryColon.add(idx); }
  });

  let out = "";
  let scriptBase = 0;
  let pendingBreak = false;
  let last: Tok | null = null;
  let lastIdx = -1;
  const frames: Frame[] = [];
  const indentNow = () => "  ".repeat(scriptBase + frames.filter((f) => f.expand).length);
  const brk = () => { if (out && !out.endsWith("\n")) out += "\n" + indentNow(); };
  const space = () => { if (out && !out.endsWith(" ") && !out.endsWith("\n")) out += " "; };
  const operandEnd = (t: Tok | null) => !!t && (t.kind === "num" || t.kind === "str" || t.kind === "regex" || (t.kind === "word" && !SPACE_AFTER_WORD.has(t.text) && !CONTROL.has(t.text) && t.text !== "function") || (t.kind === "punct" && [")", "]", "}", "++", "--"].includes(t.text)));
  const unaryPrev = (idx: number) => {
    const p = toks[idx - 1]; const pp = toks[idx - 2];
    if (!p || p.kind !== "punct") return false;
    if (!["!", "~", "+", "-", "++", "--"].includes(p.text)) return false;
    return !operandEnd(pp ?? null);
  };

  toks.forEach((tok, idx) => {
    const text = tok.text;
    // HTML tokens
    if (tok.kind === "html") {
      pendingBreak = false;
      if (text.startsWith("</script")) { scriptBase = 0; brk(); out += text; }
      else if (text.startsWith("<script")) {
        scriptBase = 0; brk();
        if (text.length > 64 && !text.endsWith("/>")) {
          const head = text.match(/^<script/)![0];
          const rest = text.slice(head.length, -1).trim();
          const attrs = rest.match(/([^\s=/>]+(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?)/g) ?? [];
          out += head + attrs.map((a) => "\n  " + a).join("") + (attrs.length ? "\n>" : ">");
          // tidy: > joins last attr line
          out = out.replace(/\n>$/, ">");
        } else out += text;
        scriptBase = 1;
      } else { brk(); out += text; }
      last = tok; lastIdx = idx; pendingBreak = true; return;
    }
    // closers
    if (tok.kind === "punct" && [")", "]", "}"].includes(text)) {
      const frame = frames.pop();
      pendingBreak = false;
      if (frame?.expand) {
        if (!frame.block && last && last.text !== "," && last.text !== frame.ch) out += ",";
        brk(); out += text;
      } else {
        if (text === "}" && frame && !frame.block && last && last.text !== "{") space();
        out += text;
      }
      last = tok; lastIdx = idx; pendingBreak = true; return;
    }
    // pending line break (statement / expanded element boundaries)
    if (pendingBreak && out && !out.endsWith("\n")) {
      const joinCurly = text === "{" && last?.text === ")";
      const joinKw = tok.kind === "word" && JOIN_AFTER_BRACE.has(text) && last?.text === "}";
      const attach = tok.kind === "punct" && [",", ";", ".", "?", "?.", "++", "--"].includes(text);
      if (!joinCurly && !joinKw && !attach) brk();
    }
    pendingBreak = false;
    // wrap over-long line comments at word boundaries (display only)
    if (tok.kind === "comment" && text.startsWith("//") && text.length > 72) {
      if (last && !out.endsWith("\n")) space();
      const ind = indentNow();
      const words = text.slice(2).trim().split(/\s+/);
      let line = "//";
      for (const w of words) {
        if ((ind + line).length + 1 + w.length > 80 && line.length > 2) { out += line + "\n" + ind + "//"; line = "// " + w; }
        else line += " " + w;
      }
      out += line;
      last = tok; lastIdx = idx; pendingBreak = true; return;
    }
    // spacing
    if (last && !out.endsWith("\n") && out) {
      const p = last;
      let sp = false;
      if (tok.kind === "punct") {
        if (text === ":") sp = ternaryColon.has(idx);
        else if (text === "(") sp = (p.kind === "word" && (CONTROL.has(p.text) || SPACE_AFTER_WORD.has(p.text))) || p.text === ",";
        else if (text === "[") sp = p.text === "," || (p.kind === "word" ? SPACE_AFTER_WORD.has(p.text) : !(p.kind === "punct" && ["(", "[", ".", "!", "~"].includes(p.text)) && !operandEnd(p));
        else if (text === "{") sp = (p.kind === "punct" && [")", "=>", "{", ",", "=", "?"].includes(p.text)) || (p.kind === "word" && ["else", "try", "finally", "do"].includes(p.text) && !operandEnd(p));
        else if (BINARY.has(text) || text === "?" || text === "=>") sp = operandEnd(p);
        else sp = false;
      } else {
        if (p.kind === "punct") {
          if (p.text === "." || p.text === "(" || p.text === "[" || p.text === "?.") sp = false;
          else if (p.text === "{") sp = true;
          else if (unaryPrev(idx - 0)) sp = false;
          else sp = true;
        } else sp = true;
        if (p.kind === "punct" && ["!", "~", "++", "--"].includes(p.text) && unaryPrev(idx)) sp = false;
      }
      if (sp) space();
    }
    out += text;
    last = tok; lastIdx = idx; void lastIdx;
    // openers / separators state
    if (tok.kind === "punct" && ["(", "[", "{"].includes(text)) {
      const p = toks[idx - 1];
      frames.push({ ch: text, expand: expandOf.get(idx) ?? false, block: text === "{" && isBlockBrace(idx), isFor: text === "(" && !!p && p.text === "for" });
      if (expandOf.get(idx)) pendingBreak = true;
    } else if (tok.kind === "punct" && text === ",") {
      const top = frames[frames.length - 1];
      if (top?.expand) pendingBreak = true;
    } else if (tok.kind === "punct" && text === ";") {
      const forAt = frames.map((f, fi) => (f.isFor ? fi : -1)).filter((v) => v >= 0).pop();
      const inForHeader = forAt !== undefined && !frames.slice(forAt + 1).some((f) => f.block);
      if (!inForHeader) pendingBreak = true;
    } else if (tok.kind === "comment") {
      pendingBreak = text.startsWith("//") || text.includes("\n");
    }
  });
  return out.trimEnd();
}
