// Render only saved pages. Pending selections, scan history and preferences stay local.
import { titleOf, sourceURL } from './brain.js';

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function driveDocument(brain) {
  const title = brain.company ? brain.company + ' — KOBO Brain' : 'KOBO Brain';
  const chunks = [];
  let length = 0;
  function line(tag, text) {
    length += text.length + 1;
    if (length > 1_000_000) throw new RangeError('This brain is too long for one Google Doc. Your previous Drive copy is intact.');
    const url = text.startsWith('Source URL: ') && sourceURL(text.slice(12));
    const content = url ? 'Source URL: <a href="' + escape(url) + '">' + escape(url) + '</a>' : escape(text);
    chunks.push('<' + tag + '>' + content + '</' + tag + '>');
  }
  line('h1', title);
  let group;
  const folder = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const paths = Object.keys(brain.files).sort((a, b) => folder(a).localeCompare(folder(b)) || a.localeCompare(b));
  for (const path of paths) {
    // README is a generated index of these same pages.
    if (path === 'README.md') continue;
    const category = folder(path);
    if (category !== group) {
      line('h2', category || 'Overview');
      group = category;
    }
    const heading = titleOf(brain, path);
    line('h3', heading);
    for (const row of brain.files[path].text.replace(/^# [^\n]*\n?/, '').split(/\r?\n/)) {
      if (/^#{1,6} /.test(row)) line('h4', row.replace(/^#{1,6} /, ''));
      else if (row.trim()) line('p', row);
    }
  }
  return '<html><head><meta charset="utf-8"></head><body>' + chunks.join('\n') + '</body></html>';
}
