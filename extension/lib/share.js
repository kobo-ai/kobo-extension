import { sourceURL, titleOf } from './brain.js';
import { dotMap } from './dot-links.js';

// Drafts are local snapshots. Never traverse a cross-link to expand a selection.
export const draftPrefix = 'kobo.share.v1.';

export function catalog(brain, index) {
  const { paths, parents, edges } = dotMap(brain, index);
  const children = new Map();
  for (const path of paths) {
    const parent = parents.get(path);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(path);
  }
  const rows = new Map();
  const stack = (children.get(undefined) || []).map(path => [path, 0]).reverse();
  while (stack.length) {
    const [path, depth] = stack.pop();
    const page = index.pages.get(path);
    const title = page?.note?.title || page?.label || titleOf(brain, path);
    const kids = children.get(path) || [];
    rows.set(path, { title, depth, kids, parent: parents.get(path) });
    for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], depth + 1]);
  }
  return { rows, edges, brain, index };
}

export function descendants(rows, path) {
  const result = [path];
  for (let i = 0; i < result.length; i++) result.push(...rows.get(result[i]).kids);
  return result;
}

export function cleanURL(value) {
  const url = sourceURL(value);
  if (!url) return '';
  const parsed = new URL(url);
  parsed.search = parsed.hash = '';
  return parsed.href;
}

function excerpt(value) {
  const text = value.split(/^## Links\s*$/im)[0]
    .replace(/^(?:#+\s|Source URL:).*$/gim, '')
    .replace(/\[\[[^\]]*\]\]|\[(?:scanned|source|document|self-declared|KOBO pick|tool|sample data)[^\]]*\]/gi, '')
    .replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();
  return text.length > 420 ? text.slice(0, 417).replace(/\s+\S*$/, '') + '…' : text;
}

function entry(data, path, selected) {
  const row = data.rows.get(path);
  let group = row;
  while (selected.has(group.parent)) group = data.rows.get(group.parent);
  const note = data.index.pages.get(path)?.note;
  const raw = data.brain.files[path]?.text || '';
  const url = note?.url || /^Source URL:\s*(\S+)/im.exec(raw)?.[1];
  return { id: crypto.randomUUID(), path, title: row.title, group: group.title,
    text: excerpt(note?.text || raw), quote: '', url: cleanURL(url),
    date: note?.date || /^Source date: (.+)$/m.exec(raw)?.[1] || /\[scanned,\s*(\d{4}-\d\d-\d\d)\]/i.exec(raw)?.[1] || '' };
}

export function snapshot(data, selected, previous) {
  const items = (previous?.items || []).filter(item => selected.has(item.path || item.id));
  const existing = new Set(items.map(item => item.path));
  for (const path of data.rows.keys()) {
    if (selected.has(path) && !existing.has(path)) items.push(entry(data, path, selected));
  }
  if (!items.length) throw new Error('Choose at least one dot.');
  const ids = new Map(items.map(item => [item.path || item.id, item.id]));
  // Retain the hierarchy separately from the undirected research links.
  for (const item of items) {
    if (item.path && data.rows.has(item.path)) item.parentId = ids.get(data.rows.get(item.path).parent) || null;
  }
  const edges = new Map();
  function connect(a, b) {
    if (a && b && a !== b) edges.set([a,b].sort().join(':'), [a,b]);
  }
  const kept = new Set(ids.values());
  for (const [a,b] of previous?.edges || []) if (kept.has(a) && kept.has(b)) connect(a,b);
  for (const [a,b] of data.edges) connect(ids.get(a), ids.get(b));
  const draft = previous || { id: crypto.randomUUID(), title: items[0].title,
    author: '', intro: '', created: new Date().toISOString().slice(0,10) };
  return { ...draft, items, edges: [...edges.values()] };
}

export function groups(items) {
  const result = new Map();
  for (const item of items) {
    const name = item.group || 'Notes';
    if (!result.has(name)) result.set(name, []);
    result.get(name).push(item);
  }
  return [...result];
}
