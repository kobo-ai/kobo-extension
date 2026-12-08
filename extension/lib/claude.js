import { MAX_FILES, PATH, writeZip, zipEntries } from './brain.js';

const encoder = new TextEncoder();

export async function claudeInstaller(brain) {
  const files = Object.entries(brain.files);
  if (!files.length) throw new Error('Save a note first, then connect Claude.');
  if (files.length > MAX_FILES) throw new Error('The Claude connector supports up to 200 pages.');

  let bytes = 0;
  const pages = files.map(([path, file]) => {
    if (!PATH.test(path) || typeof file.text !== 'string') throw new Error('A saved page could not be read.');
    bytes += encoder.encode(file.text).length;
    return { path, text: file.text, mtime: Math.floor((file.updated || Date.now()) / 1000) };
  });
  if (bytes > 64_000_000) throw new Error('This brain exceeds the 64 MB connector limit.');

  const response = await fetch(chrome.runtime.getURL('assets/snapshot-template.mcpb'));
  if (!response.ok) throw new Error('The connector is missing. Reload the latest KOBO extension.');
  const template = await zipEntries(await response.arrayBuffer(), () => true);
  const entries = template.map(([name, data]) => ({ name: encoder.encode(name), data }));
  // Page names and text are data inside a single JSON file, separate from the server code.
  entries.push({ name: encoder.encode('snapshot.json'), data: encoder.encode(JSON.stringify({ files: pages })) });
  return writeZip(entries);
}
