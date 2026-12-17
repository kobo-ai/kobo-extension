// Folder scan: list the files of a folder the user picked and check the ones that hold text.
// Read-only. Nothing in the folder is changed and nothing leaves the computer.
import { zipEntries } from './brain.js';
import { inspect } from './trust.js';

export const LIMITS = { files: 5000, depth: 6, read: 400, textBytes: 2_000_000, docBytes: 12_000_000 };
const SKIP = /^(\.|~\$|node_modules$|__MACOSX$|\$RECYCLE\.BIN$|desktop\.ini$|thumbs\.db$|System Volume Information$)/i;
const KINDS = [[/\.(md|markdown|txt)$/i, 'text'], [/\.(html?|xhtml)$/i, 'html'], [/\.docx$/i, 'docx']];
export const kindOf = (name) => (KINDS.find(([re]) => re.test(name)) || [null, 'other'])[1];
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(\.0+)?\s*(;|$)|font-size\s*:\s*[0-3](\.\d+)?\s*(px|pt)?\s*(;|$)|(^|;)\s*color\s*:\s*(#fff(fff)?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|transparent)\s*(;|$)|(left|top|text-indent)\s*:\s*-\d{3,}/i;

/** Walk a directory handle (File System Access API). Returns [{ path, name, get() }]. */
export async function walk(handle, onProgress = () => {}) {
  const out = [];
  async function visit(dir, prefix, depth) {
    for await (const [name, child] of dir.entries()) {
      if (out.length >= LIMITS.files) return;
      if (SKIP.test(name)) continue;
      if (child.kind === 'directory') {
        if (depth >= LIMITS.depth) { out.push({ path: prefix + name, name, skipped: 'depth limit' }); continue; }
        try { await visit(child, prefix + name + '/', depth + 1); }
        catch { out.push({ path: prefix + name, name, skipped: 'inaccessible folder' }); }
      }
      else { out.push({ path: prefix + name, name, get: () => child.getFile() }); if (out.length % 50 === 0) onProgress(out.length); }
    }
  }
  await visit(handle, '', 0);
  return out;
}

/** Same shape from a folder chosen through a file input (fallback where the folder dialog is unavailable). */
export function fromInput(fileList) {
  const out = [];
  for (const file of fileList) {
    const rel = (file.webkitRelativePath || file.name).split('/'); if (rel.length > 1) rel.shift();
    if (rel.some((part) => SKIP.test(part)) || rel.length > LIMITS.depth + 1) continue;
    out.push({ path: rel.join('/'), name: file.name, get: async () => file });
    if (out.length >= LIMITS.files) break;
  }
  return out;
}

const tidy = (s) => s.replace(/[ \t\r\f\v ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Visible text and hidden pieces of an HTML file. Parsed inertly: no script runs, nothing is loaded. Inline styles only. */
export function readHtml(source) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const hidden = []; let visible = '';
  const BLOCK = /^(P|DIV|LI|TR|H[1-6]|SECTION|ARTICLE|BR|TABLE|UL|OL|BLOCKQUOTE|PRE|HEADER|FOOTER)$/;
  const why = (el) => {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|TITLE)$/.test(n.tagName)) return 'skip';
      if (n.hasAttribute('hidden')) return 'hidden attribute';
      const style = n.getAttribute('style') || '';
      if (style && HIDDEN_STYLE.test(style) && !(/(^|;)\s*color\s*:/i.test(style) && /background/i.test(style) && !/display|visibility|opacity|font-size|left|top|text-indent/i.test(style))) return 'hidden by inline style';
    }
    return '';
  };
  const walker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
  let lastBlock = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 8) { const t = tidy(node.data); if (t && hidden.length < 30) hidden.push({ reason: 'HTML comment', text: t.slice(0, 500) }); continue; }
    const parent = node.parentElement; if (!parent || !node.data.trim()) { if (node.data && visible && !/\s$/.test(visible)) visible += ' '; continue; }
    const reason = why(parent);
    if (reason === 'skip') continue;
    if (reason) { if (hidden.length < 30) hidden.push({ reason, text: tidy(node.data).slice(0, 500) }); continue; }
    let block = parent; while (block && !BLOCK.test(block.tagName) && block.parentElement) block = block.parentElement;
    if (lastBlock && block !== lastBlock && visible && !visible.endsWith('\n')) visible += '\n';
    lastBlock = block; visible += node.data;
  }
  return { text: tidy(visible), hidden };
}

/** Visible text and hidden runs of a Word file: white or near-white text, "hidden" formatting, font under 3pt. */
export async function readDocx(buffer) {
  const [entry] = await zipEntries(buffer, (name) => name === 'word/document.xml', 5000);
  if (!entry) throw new Error('not_a_docx');
  const xml = new DOMParser().parseFromString(new TextDecoder('utf-8').decode(entry[1]), 'application/xml');
  if (xml.getElementsByTagName('parsererror').length) throw new Error('not_a_docx');
  const on = (el) => el && !/^(0|false|off|none)$/i.test(el.getAttribute('w:val') || '');
  const hidden = []; const lines = [];
  for (const p of xml.getElementsByTagName('w:p')) {
    let line = '';
    for (const r of p.getElementsByTagName('w:r')) {
      let text = '';
      for (const c of r.childNodes) { if (c.nodeName === 'w:t') text += c.textContent; else if (c.nodeName === 'w:tab') text += ' '; else if (c.nodeName === 'w:br' || c.nodeName === 'w:cr') text += '\n'; }
      if (!text) continue;
      const props = r.getElementsByTagName('w:rPr')[0]; let reason = '';
      if (props) {
        const colour = (props.getElementsByTagName('w:color')[0]?.getAttribute('w:val') || '').toLowerCase();
        const size = Number(props.getElementsByTagName('w:sz')[0]?.getAttribute('w:val') || 0); // half-points
        const shaded = props.getElementsByTagName('w:shd')[0] || props.getElementsByTagName('w:highlight')[0];
        if (on(props.getElementsByTagName('w:vanish')[0]) || on(props.getElementsByTagName('w:webHidden')[0])) reason = 'hidden text formatting';
        else if (/^[0-9a-f]{6}$/.test(colour) && !shaded && [0, 2, 4].every((i) => parseInt(colour.slice(i, i + 2), 16) >= 0xf5)) reason = 'white text';
        else if (size > 0 && size < 6) reason = `font size ${size / 2}pt`;
      }
      if (reason) { const last = hidden[hidden.length - 1]; if (last && last.reason === reason && last.p === p) last.text += text; else if (hidden.length < 30) hidden.push({ reason, text, p }); }
      else line += text;
    }
    lines.push(line);
  }
  return { text: tidy(lines.join('\n')), hidden: hidden.map((h) => ({ reason: h.reason, text: tidy(h.text).slice(0, 500) })).filter((h) => h.text) };
}

/**
 * Check the entries of a folder. Returns { total, checked, flagged, listed, items }.
 * items: [{ path, name, kind, size, status, inspection?, text? }] with status
 * 'clean' | 'flagged' | 'listed' (type not checked) | 'too large' | 'unreadable' | 'not read' (over the limit of files read).
 */
export async function scanFolder(entries, onProgress = () => {}) {
  const items = []; let read = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]; const kind = kindOf(entry.name);
    const item = { path: entry.path, name: entry.name, kind, size: 0, status: 'listed' };
    items.push(item);
    if (entry.skipped) { item.status = entry.skipped; continue; }
    if (kind === 'other') continue;
    if (read >= LIMITS.read) { item.status = 'not read'; continue; }
    try {
      const file = await entry.get(); item.size = file.size;
      if (file.size > (kind === 'docx' ? LIMITS.docBytes : LIMITS.textBytes)) { item.status = 'too large'; continue; }
      read++;
      let text = '', hidden = null;
      if (kind === 'text') text = await file.text();
      else if (kind === 'html') ({ text, hidden } = readHtml(await file.text()));
      else ({ text, hidden } = await readDocx(await file.arrayBuffer()));
      item.inspection = inspect(text, { hidden });
      item.text = item.inspection.text.slice(0, 60_000);
      item.textKept = item.inspection.textKept.slice(0, 60_000);
      item.status = item.inspection.findings.length ? 'flagged' : 'clean';
    } catch (error) { item.status = 'unreadable'; }
    if (i % 10 === 0) { onProgress(i + 1, entries.length); await new Promise((r) => setTimeout(r, 0)); }
  }
  const checked = items.filter((x) => x.status === 'clean' || x.status === 'flagged');
  return { total: items.length, checked: checked.length, flagged: checked.filter((x) => x.status === 'flagged').length, listed: items.length - checked.length, items };
}
