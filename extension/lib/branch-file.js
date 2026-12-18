import { MAX_FILES, setText, noteRemoved, slug, sourceURL } from './brain.js';
import { scanText } from './scan.js';
import { groups } from './share.js';

const format = 'kobo-branches-v1';
const maxBytes = 2_000_000;
const encoder = new TextEncoder();
const invalid = () => { throw new Error('This isn’t a valid KOBO branch file.'); };

// Number only the chosen dots. Local paths, stable IDs and unpublished fields never travel.
export function branchData(draft, selected) {
  const items = draft.items.filter(item => !selected || selected.has(item.id));
  const index = new Map(items.map((item, i) => [item.id, i]));
  return {
    format, author: draft.author || '',
    items: items.map(({ title, group, text, quote, url, date, parentId }) => ({
      title, group: group || 'Notes', text, quote, url, date, parent: index.get(parentId) ?? null,
    })),
    edges: draft.edges.filter(([a,b]) => index.has(a) && index.has(b)).map(([a,b]) => [index.get(a),index.get(b)]),
  };
}

export function branchDownload(draft, selected) {
  const data = branchData(draft, selected);
  const names = groups(data.items).map(([name]) => slug(name));
  const blob = new Blob([JSON.stringify(data)], { type:'application/octet-stream' });
  if (!data.items.length || data.items.length >= MAX_FILES || blob.size > maxBytes) {
    throw new Error('Choose a smaller selection to share.');
  }
  return { blob, name: (names.length <= 2 ? names.join('-') : 'kobo-branches') + '.kobo' };
}

async function fingerprint(parts) {
  const bytes = await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
}

// Scan before preview. Only the index pairs below can create links in the recipient's Brain.
export async function readBranch(file) {
  if (file.size > maxBytes) throw new Error('This .kobo file is too large. Ask for a smaller branch.');
  let data;
  try { data = JSON.parse(await file.text()); } catch { invalid(); }
  if (data?.format !== format || !Array.isArray(data.items) || !data.items.length ||
      data.items.length >= MAX_FILES || !Array.isArray(data.edges) || data.edges.length > 20000) invalid();
  const findings = [];
  function clean(value, max, single = false) {
    if (typeof value !== 'string' || value.length > max) invalid();
    const scan = scanText(value);
    findings.push(...scan.findings);
    const plain = scan.text.replace(/\[{2,}/g,'(').replace(/\]{2,}/g,')')
      .replace(/^(\s*)Source URL:/gim,'$1Source link:').trim();
    return single ? plain.replace(/\s+/g,' ') : plain;
  }
  const author = clean(data.author, 100, true);
  const valid = id => Number.isInteger(id) && id >= 0 && id < data.items.length;
  const items = data.items.map((row,id) => {
    if (!row || (row.parent !== null && !valid(row.parent))) invalid();
    const start = findings.length;
    const title = clean(row.title, 240, true);
    const group = clean(row.group, 240, true);
    const text = clean(row.text, 4000), quote = clean(row.quote, 2000);
    const date = clean(row.date, 40, true);
    if (!title || !group || typeof row.url !== 'string' || row.url.length > 8192) invalid();
    const url = sourceURL(row.url);
    if (row.url && (!url || /[\r\n]|\[\[/.test(url) || clean(url,8192) !== url)) invalid();
    return { id, title, group, text, quote, date, url, parent:row.parent, removed:findings.length-start };
  });
  for (const item of items) {
    const seen = new Set([item.id]);
    for (let id = item.parent; id !== null; id = items[id].parent) {
      if (seen.has(id)) invalid();
      seen.add(id);
    }
  }
  const edges = data.edges.map(pair => {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(valid) || pair[0] === pair[1]) invalid();
    return pair;
  });
  const occurrences = new Map();
  await Promise.all(items.map(async item => {
    // Distinct dots can have identical excerpts. Do not merge a parent with its child.
    const content = JSON.stringify([author,item.group,item.title,item.text,item.quote,item.url,item.date]);
    const n = occurrences.get(content) || 0;
    occurrences.set(content,n+1);
    item.key = await fingerprint(['dot',content,n]);
    item.groupKey = await fingerprint(['branch',author,item.group]);
  }));
  return { author, items, edges, findings };
}

function markdown(item, author) {
  return ['# ' + item.title, item.text, item.quote, author && 'Shared by ' + author,
    item.date && 'Source date: ' + item.date, item.url && 'Source URL: ' + item.url].filter(Boolean).join('\n\n');
}

export function planBranch(brain, data, selected) {
  const known = new Map(Object.entries(brain.files).filter(([,f]) => f.sharedKey).map(([path,f]) => [f.sharedKey,path]));
  const items = data.items.filter(item => selected.has(item.id));
  const additions = [], paths = new Map(), roots = new Map(), reserved = new Set(Object.keys(brain.files));
  function reserve(key, item) {
    if (known.has(key)) return known.get(key);
    const base = 'shared/' + slug(item.title);
    let path = base + '.md';
    for (let n = 2; reserved.has(path); n++) path = base + '-' + n + '.md';
    reserved.add(path);
    known.set(key,path);
    additions.push({path, key, item});
    return path;
  }
  for (const item of items) paths.set(item.id,reserve(item.key,item));
  for (const [name, members] of groups(items)) {
    const top = members.filter(item => !paths.has(item.parent));
    if (!top.length) continue;
    const root = top.find(item => item.title === name);
    roots.set(name,root ? paths.get(root.id) : reserve(top[0].groupKey,{title:name}));
  }
  const branches = [], connections = [];
  const pairs = new Set();
  const pair = (a,b) => [a,b].sort().join('|');
  for (const item of items) {
    const child = paths.get(item.id);
    const parent = paths.get(item.parent) || roots.get(item.group);
    if (parent && parent !== child) {
      branches.push([child,parent]);
      pairs.add(pair(child,parent));
    }
  }
  for (const [a,b] of data.edges) {
    const from = paths.get(a), to = paths.get(b);
    if (from && to && from !== to && !pairs.has(pair(from,to))) {
      connections.push([from,to]);
      pairs.add(pair(from,to));
    }
  }
  const room = MAX_FILES - 1 - Object.keys(brain.files).filter(p => p !== 'README.md').length;
  return { additions, branches, connections, room, focus:roots.values().next().value || paths.values().next().value };
}

// Called inside changeBrain's exclusive lock. Recheck room and duplicates against current storage.
export function addBranch(brain, data, selected) {
  const plan = planBranch(brain,data,selected);
  if (!plan.additions.length) throw new Error('These dots are already in your Brain.');
  if (plan.room < plan.additions.length) throw new Error('Not enough room. Choose fewer dots.');
  const fresh = new Set();
  for (const {path,key,item} of plan.additions) {
    setText(brain,path,markdown(item,data.author),'import');
    noteRemoved(brain,path,item.removed);
    brain.files[path].sharedKey = key;
    fresh.add(path);
  }
  // Existing dots keep their local edits and placement.
  (brain.branches ||= []).push(...plan.branches.filter(([child]) => fresh.has(child)));
  (brain.connections ||= []).push(...plan.connections.filter(([a,b]) => fresh.has(a) || fresh.has(b)));
  return { added:fresh.size, focus:plan.focus };
}
