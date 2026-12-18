import { workspace } from './workspace-store.js';
import { BRAIN_KEY, PATH, exportZip, importMarkdown, sourceURL, zipEntries } from './brain.js';
import { DEALS_KEY, currentStage, readDeals, stages } from './deals.js';
import { scanText } from './scan.js';
import { dotMap } from './dot-links.js';
import { dealIndex } from './deal-wiki.js';
import { download } from './ui.js';

const manifestPath = 'KOBO Backup/workspace.json';
const format = 'kobo-backup-v1';

export function snapshot() {
  return workspace.get([BRAIN_KEY, DEALS_KEY]);
}

export async function downloadBackup() {
  return download(backupBlob(await snapshot()), 'kobo-backup.zip');
}

export function backupBlob(state) {
  const brain = state[BRAIN_KEY] || { files: {}, company: '' };
  const pages = Object.fromEntries(Object.entries(brain.files).map(([path, { updated, scan, folderScan, driveId, sharedKey }]) =>
    [path, { updated, folderScan, driveId, sharedKey, removed: scan?.removed || 0, kept: scan?.kept || 0 }]));
  const manifest = { format, company: brain.company, pages, deals: readDeals(state[DEALS_KEY]).map(deal => ({ ...deal, stage: currentStage(deal).id })) };
  const { connections, branches } = dotMap(brain, dealIndex(manifest.deals));
  if (connections.length) manifest.connections = connections;
  if (branches.length) manifest.branches = branches;
  const encoder = new TextEncoder();
  const entry = { name: encoder.encode(manifestPath), data: encoder.encode(JSON.stringify(manifest)) };
  return exportZip(brain, 'KOBO Brain', [entry]);
}

function requireValid(value) {
  if (!value) throw new Error('invalid_backup');
}
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;

function uniqueId(id, used) {
  requireValid(typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id) && !used.has(id));
  used.add(id);
  return id;
}

function readDeal(record, ids, clean) {
  requireValid(object(record) && stages.some(s => s.id === record.stage) && Array.isArray(record.notes));
  const id = uniqueId(record.id, ids);
  const name = clean(record.name, 'Deal name');
  const noteIds = new Set(), numbers = new Set();
  const notes = record.notes.map(note => {
    requireValid(object(note) && count(note.number) && note.number > 0 && !numbers.has(note.number));
    numbers.add(note.number);
    const label = name + ' · S' + note.number;
    const url = note.url ? sourceURL(note.url) : '';
    requireValid(!note.url || (typeof note.url === 'string' && url));
    return {
      id: uniqueId(note.id, noteIds), number: note.number, url,
      title: clean(note.title, label), text: clean(note.text, label), date: clean(note.date, label),
      pageTitle: clean(note.pageTitle ?? '', label), question: clean(note.question ?? '', label),
    };
  });
  requireValid(count(record.nextSourceNumber) && record.nextSourceNumber > 0 && notes.every(n => n.number < record.nextSourceNumber));
  const deal = { id, name, stage: record.stage, notes, nextSourceNumber: record.nextSourceNumber };
  if (record.points !== undefined) {
    requireValid(object(record.points));
    deal.points = {};
    for (const [stageId, fields] of Object.entries(record.points)) {
      const stage = stages.find(s => s.id === stageId);
      requireValid(stage && object(fields));
      const points = deal.points[stageId] = {};
      for (const [field, point] of Object.entries(fields)) {
        requireValid(stage.fields.includes(field) && object(point) && (!point.source || noteIds.has(point.source)));
        points[field] = { value: clean(point.value, name + ' · ' + field), source: point.source || '' };
      }
    }
  }
  return deal;
}

export async function readBackup(buffer, keepWording = false) {
  const entries = await zipEntries(buffer, name => !name.startsWith('__MACOSX/') && (name.endsWith('.md') || name === manifestPath));
  const markdown = entries.filter(([name]) => name.endsWith('.md'));
  const manifests = entries.filter(([name]) => name === manifestPath);
  if (!manifests.length) return importMarkdown(markdown, { keepWording });
  requireValid(manifests.length === 1);
  const data = JSON.parse(new TextDecoder().decode(manifests[0][1]));
  requireValid(object(data) && data.format === format && object(data.pages) && Array.isArray(data.deals));
  const paths = new Set(markdown.map(([name]) => name));
  requireValid(paths.size === markdown.length && paths.size === Object.keys(data.pages).length);
  for (const [path, meta] of Object.entries(data.pages)) {
    requireValid(PATH.test(path) && paths.has('KOBO Brain/' + path) && object(meta) && count(meta.removed) && count(meta.kept));
  }
  const found = [];
  function clean(value, path) {
    requireValid(typeof value === 'string');
    const result = scanText(value, { keepWording });
    if (result.findings.length) found.push({ path, findings: result.findings });
    return result.text;
  }
  const ids = new Set();
  const deals = data.deals.map(record => readDeal(record, ids, clean));
  const result = importMarkdown(markdown, { keepWording, allowEmpty: true, company: clean(data.company, 'Company') });
  for (const [path, file] of Object.entries(result.brain.files)) {
    const meta = data.pages[path];
    requireValid(meta);
    if (typeof meta.sharedKey === 'string' && /^[a-f0-9]{64}$/.test(meta.sharedKey)) file.sharedKey = meta.sharedKey;
    if (typeof meta.driveId === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(meta.driveId) && path.startsWith('documents/')) file.driveId = meta.driveId;
    if (meta.folderScan !== undefined) {
      const scan = meta.folderScan;
      requireValid(path.startsWith('documents/') && object(scan) && typeof scan.id === 'string' &&
        /^[a-f0-9-]{36}$/.test(scan.id) && count(scan.at) &&
        typeof scan.name === 'string' && scan.name.length <= 255 &&
        typeof scan.relativePath === 'string' && scan.relativePath.length <= 2048);
      file.folderScan = { id: scan.id, at: scan.at, name: clean(scan.name, path), relativePath: clean(scan.relativePath, path) };
    }
    if (count(meta.updated)) file.updated = meta.updated;
    file.scan.removed += meta.removed;
    file.scan.kept = Math.max(file.scan.kept || 0, meta.kept);
  }
  for (const field of ['connections', 'branches']) {
    if (data[field] === undefined) continue;
    requireValid(Array.isArray(data[field]) && data[field].every(pair =>
      Array.isArray(pair) && pair.length === 2 && pair.every(id => typeof id === 'string')));
    result.brain[field] = data[field];
  }
  const map = dotMap(result.brain, dealIndex(deals));
  requireValid(map.branches.length === (data.branches?.length || 0));
  for (const [a,b] of data.connections || []) requireValid(a !== b && map.paths.has(a) && map.paths.has(b));
  return { ...result, found: result.found.concat(found), deals };
}

// Use the same locks as note capture and pipeline edits. Check for changes made during review.
export function restoreBackup(result, expected) {
  const values = { [BRAIN_KEY]: result.brain };
  if (result.deals) values[DEALS_KEY] = result.deals;
  const write = async () => {
    const current = await snapshot();
    for (const key of Object.keys(values)) {
      if (JSON.stringify(current[key]) !== JSON.stringify(expected[key])) throw new Error('workspace_changed');
    }
    await workspace.set(values);
  };
  return navigator.locks.request(BRAIN_KEY, () => result.deals ? navigator.locks.request(DEALS_KEY, write) : write());
}
