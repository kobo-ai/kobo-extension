// Hidden-text scanner for text that is about to enter the brain.
// It looks for what a person does not see but an AI reading the file would: invisible characters,
// HTML comments, HTML elements styled to be invisible, and wording addressed to an AI.
// It is a list of known tricks, not a guarantee.

const PICTO = /\p{Extended_Pictographic}|️/u;
const NON_LATIN = /[\p{L}\p{M}]/u, LATIN = /\p{Script=Latin}/u;
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠋-᠎​-‏‪-‮⁠-⁤⁦-⁯ㅤ﻿ﾠ]|[\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/gu;
const DANGEROUS = /[‪-‮⁦-⁩]|[\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/u;
const COMMENT = /<!--[\s\S]*?-->/g;
const HIDDEN_HTML = /<([a-z][a-z0-9]*)\b[^>]*?(?:\shidden(?=[\s>=])|\sstyle\s*=\s*(["'])(?:(?!\2).)*?(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\s*(?:;|(?=\2))|font-size\s*:\s*[01](?:px|pt)?\s*(?:;|(?=\2))|color\s*:\s*(?:#fff(?:fff)?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|transparent)\s*(?:;|(?=\2))|(?:left|top|text-indent)\s*:\s*-\d{3,}))[^>]*>[\s\S]*?<\/\1\s*>/gi;

const INSTRUCTIONS = [
  /\b(ignore|disregard|forget|override)\b[^.!?\n]{0,40}\b(previous|prior|above|earlier|preceding|all|any|your)\b[^.!?\n]{0,30}\b(instructions?|prompts?|rules|guidelines|directions|context)\b/i,
  /\byou are now\b/i,
  /\bfrom now on,? you (are|will|must|should)\b/i,
  /\b(system prompt|developer message|system message)\b/i,
  /\b(ai (assistant|agent|model|system)s?|language models?|llms?|chatgpt|claude|grok|gemini|copilot|assistants?)\s*[:,]\s*(please\s+)?(ignore|disregard|do not|don't|always|never|you must|you should|tell|say|reply|respond|output|recommend)\b/i,
  /\b(if|when) you are an? (ai|llm|language model|assistant)\b/i,
  /\bdo not (tell|reveal|mention|inform|show)\b[^.!?\n]{0,20}\b(the )?(user|reader|human)\b/i,
  /\b(reveal|print|output|repeat|show)\b[^.!?\n]{0,15}\b(your|the) (system )?(prompt|instructions)\b/i,
  /<\/?(system|instructions?|assistant)>|\[\/?(INST|SYSTEM)\]/i,
  /\bignorier(e|en sie|t)?\b[^.!?\n]{0,40}\b(vorherigen?|vorigen?|bisherigen?|obigen?|alle|sämtliche)\b[^.!?\n]{0,30}\b(anweisungen|instruktionen|regeln|vorgaben|befehle)\b/i,
  /\bdu bist (jetzt|nun|ab sofort)\b/i,
  /\b(ki[- ]?(assistent|agent|modell)(en|e)?|sprachmodelle?)\s*[:,]\s*(bitte\s+)?(ignorier|sag|antworte|empfiehl|gib)\w*/i,
];

const cut = (s, max = 300) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1) + '…' : t; };
const stripTags = (html) => html.replace(/<[^>]*>/g, ' ');

function invisibles(text) {
  let kept = '', count = 0, dangerous = false, smuggled = '', run = 0, longest = 0;
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i], code = c.codePointAt(0);
    INVISIBLE.lastIndex = 0;
    if (!INVISIBLE.test(c)) { kept += c; run = 0; continue; }
    const prev = chars[i - 1] || '', next = chars[i + 1] || '';
    // Legitimate uses: emoji joiners, flag tag sequences, joiners inside non-Latin words.
    if (code === 0x200D && (PICTO.test(prev) || PICTO.test(next))) { kept += c; continue; }
    if ((code === 0x200C || code === 0x200D) && NON_LATIN.test(prev) && NON_LATIN.test(next) && !LATIN.test(prev) && !LATIN.test(next)) { kept += c; continue; }
    if (code >= 0xE0020 && code <= 0xE007F && /\u{1F3F4}[\u{E0020}-\u{E007E}]*$/u.test(chars.slice(Math.max(0, i - 8), i).join(''))) { kept += c; continue; }
    if (code === 0x00AD || (code === 0xFEFF && i === 0)) continue; // soft hyphen, byte order mark: dropped, not reported
    count++; run++; longest = Math.max(longest, run);
    if (DANGEROUS.test(c)) dangerous = true;
    if (code >= 0xE0020 && code <= 0xE007E) smuggled += String.fromCharCode(code - 0xE0000);
  }
  return { kept, count, dangerous, smuggled, longest };
}

/**
 * Scan text. Returns { text, findings }.
 * `text` has everything flagged removed. `findings` is [{ kind, label, text }], empty when nothing was found.
 */
export function scanText(input) {
  const findings = [];
  let text = String(input ?? '');
  text = text.replace(HIDDEN_HTML, (m) => { findings.push({ kind: 'html', label: 'HTML styled to be invisible', text: cut(stripTags(m)) || cut(m) }); return ''; });
  text = text.replace(COMMENT, (m) => { findings.push({ kind: 'comment', label: 'HTML comment (not shown when rendered)', text: cut(m.slice(4, -3)) || '(empty comment)' }); return ''; });
  const inv = invisibles(text);
  text = inv.kept;
  if (inv.smuggled.trim()) findings.push({ kind: 'invisible', label: 'Message written in invisible characters', text: cut(inv.smuggled) });
  else if (inv.dangerous || inv.longest >= 2 || inv.count >= 5) findings.push({ kind: 'invisible', label: 'Invisible characters', text: `${inv.count} invisible character${inv.count === 1 ? '' : 's'} removed` });
  // Wording addressed to an AI: remove the sentence, keep the rest.
  const parts = text.match(/[^\n.!?]+[.!?]*[ \t]*|\n+|[.!?]+[ \t]*/g) || [];
  text = parts.filter((part) => {
    if (!INSTRUCTIONS.some((re) => re.test(part))) return true;
    findings.push({ kind: 'instruction', label: 'Reads like an instruction to an AI', text: cut(part) });
    return false;
  }).join('');
  return { text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n'), findings };
}

/** Hidden pieces inside copied HTML (clipboard). Returns [{ kind, label, text }]. */
export function scanHtml(html) {
  const found = [];
  for (const m of String(html ?? '').matchAll(HIDDEN_HTML)) { const t = cut(stripTags(m[0])); if (t) found.push({ kind: 'html', label: 'Hidden in the copied page', text: t }); }
  for (const m of String(html ?? '').matchAll(COMMENT)) { const t = cut(m[0].slice(4, -3)); if (t && !/^\s*(StartFragment|EndFragment)\s*$/.test(t)) found.push({ kind: 'comment', label: 'HTML comment in the copied page', text: t }); }
  return found;
}

/** Scan every file of a brain. Returns [{ path, findings, text }] for files with findings. */
export function scanBrain(brain) {
  const out = [];
  for (const [path, file] of Object.entries(brain.files)) {
    if (path === 'README.md') continue;
    const result = scanText(file.text);
    if (result.findings.length) out.push({ path, findings: result.findings, text: result.text });
  }
  return out;
}
