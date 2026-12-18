// Shared UI helpers. All file text is rendered with textContent: brain files can hold text copied from web pages.
import { categories, display, slug, sourceURL } from './brain.js';

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value; else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value); else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

/** Populate the category menu with this brain's folders and a new-folder field. */
export function categoryPicker(select, brain, preset = 'note') {
  select.replaceChildren(...categories(brain).map(([value, text]) => el('option', { value, text })),
    el('option', { value: 'new-folder', text: 'New folder…' }));
  select.value = preset;
  const input = el('input', { type: 'text', maxlength: '60', placeholder: 'Folder name', 'aria-label': 'New folder name' });
  input.hidden = true;
  select.onchange = () => {
    input.hidden = select.value !== 'new-folder';
    if (!input.hidden) input.focus();
  };
  return { input, value() {
    if (select.value !== 'new-folder') return select.value;
    if (!input.value.trim()) { input.focus(); return ''; }
    return 'folder:' + slug(input.value);
  } };
}

/** Render one Markdown file as DOM. Supports headings, list items, wikilinks and trailing [origin] tags. */
export function renderFile(path, text, { exists, onOpen }) {
  const doc = el('div', { class: 'doc' });
  doc.append(el('p', { class: 'eyebrow', text: path }));
  let list = null;
  const inline = (parent, line) => {
    // Peel trailing [origin] and [scanned …] tags so they can be shown as quiet source lines.
    const tags = []; let body = line;
    for (let m; (m = /\s?(\[(?:self-declared|source|document|tool|sample data|KOBO pick|scanned)[^\]]*\])\s*$/.exec(body)); ) { tags.unshift(m[1]); body = body.slice(0, m.index); }
    let last = 0;
    for (const m of body.matchAll(/\[\[([^\[\]|#\n]{1,323})(?:[|#][^\[\]\n]{0,120})?\]\]/g)) {
      parent.append(body.slice(last, m.index));
      const target = m[1].trim().replace(/\.md$/, '') + '.md';
      const known = exists(target);
      const link = el('button', { class: 'wl' + (known ? '' : ' missing'), type: 'button', text: display(target) });
      if (known) link.addEventListener('click', () => onOpen(target)); else link.disabled = true;
      parent.append(link); last = m.index + m[0].length;
    }
    parent.append(body.slice(last));
    for (const tag of tags) parent.append(' ', el('span', { class: 'src' + (tag.startsWith('[scanned') ? ' is-scan' : ''), text: tag }));
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) { list = null; continue; }
    if (line.startsWith('Source URL: ') && sourceURL(line.slice(12))) {
      const href = sourceURL(line.slice(12));
      doc.append(el('p', {}, el('a', { class: 'src', href, target: '_blank', rel: 'noreferrer noopener', text: href })));
      list = null;
    }
    else if (line.startsWith('# ')) { doc.append(el('h3', { text: line.slice(2) })); list = null; }
    else if (line.startsWith('## ')) { doc.append(el('h4', { text: line.slice(3) })); list = null; }
    else if (/^- /.test(line)) { if (!list) { list = el('ul'); doc.append(list); } const li = el('li'); inline(li, line.slice(2)); list.append(li); }
    else { const p = el('p'); inline(p, line); doc.append(p); list = null; }
  }
  return doc;
}

export function download(blob, name) {
  if (globalThis.koboMac) return koboMac.save(blob, name);
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function summary(s) {
  if (!s.files) return 'Empty brain';
  const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  return `${n(s.files, 'file')} · ${n(s.links, 'link')}`;
}

/** Short human date for logs and badges. */
export function when(ms) {
  const d = new Date(ms); const now = new Date();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? `today, ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}

/** A modal sheet inside `overlay`. Returns a close function. */
export function sheet(overlay, { title, intro, body = [], actions = [], modal = false }) {
  const opener = document.activeElement;
  const origin = opener?.closest('.view');
  const dialog = el(modal ? 'dialog' : 'div', { class: 'sheet', role: 'dialog', 'aria-label': title });
  const close = () => {
    if (dialog.parentNode !== overlay) return;
    if (modal) dialog.close();
    overlay.hidden = true;
    overlay.replaceChildren();
    // Saving a deal can re-render the button that opened the dialog.
    if (modal && !opener?.isConnected && origin && !origin.hidden) {
      const replacement = Array.from(origin.querySelectorAll('button')).find(b => b.textContent === opener.textContent);
      (replacement || origin.querySelector('button'))?.focus();
    }
  };
  const buttons = el('div', { class: 'row' }, ...actions.map((a) => el('button', { class: 'btn' + (a.primary ? ' primary' : ''), type: 'button', onclick: () => a.run(close) }, a.label)));
  dialog.append(el('h2', { text: title }), ...(intro ? [el('p', { class: 'muted', text: intro })] : []), ...body, buttons);
  overlay.replaceChildren(dialog);
  overlay.hidden = false;
  if (modal) {
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.showModal();
  }
  return close;
}
