import { titleOf } from './brain.js';
import { el, sheet } from './ui.js';

export function scannedFolders(brain, review) {
  const groups = new Map();
  for (const [path, file] of Object.entries(brain.files)) {
    if (!path.startsWith('documents/')) continue;
    const scan = file.folderScan;
    // Older versions saved relative document paths, without the selected root folder.
    if (!scan && file.scan?.source !== 'folder' && !/^\[document: .+, \d{4}-\d{2}-\d{2}\]/m.test(file.text)) continue;
    const key = scan?.id || '';
    if (!groups.has(key)) groups.set(key, { name: scan?.name || 'Earlier folder scans', at: scan?.at, paths: [] });
    groups.get(key).paths.push(path);
  }
  if (!groups.size) return null;
  const section = el('section', { class: 'scan-groups' }, el('h2', { text: 'Scanned folders' }));
  for (const group of [...groups.values()].sort((a, b) => (b.at || 0) - (a.at || 0))) {
    const count = group.paths.length;
    const detail = count + (count === 1 ? ' page' : ' pages') +
      (group.at ? ' · ' + new Date(group.at).toLocaleString() : ' · original folder unknown');
    section.append(el('div', { class: 'scan-group' },
      el('div', {}, el('b', { text: group.name }), el('div', { class: 'muted', text: detail })),
      el('button', { type: 'button', class: 'ghost', onclick: () => review(group.paths, group) }, 'Review pages')));
  }
  return section;
}

export function confirmPageRemoval(overlay, brain, paths, group, remove) {
  const reviewed = new Map(paths.map(path => [path, structuredClone(brain.files[path])]));
  const selected = new Set(group && !group.at ? [] : paths);
  const error = el('p', { class: 'error', role: 'alert' });
  const choices = el('div', { class: 'remove-choices' });
  for (const path of group ? paths : []) {
    const file = reviewed.get(path);
    const input = el('input', { type: 'checkbox' });
    input.checked = selected.has(path);
    input.onchange = () => {
      if (input.checked) selected.add(path); else selected.delete(path);
      update();
    };
    choices.append(el('label', {}, input, file.folderScan?.relativePath || path));
  }
  const submit = el('button', { type: 'button', class: 'btn remove-pages' });
  function update() {
    submit.disabled = selected.size === 0;
    submit.textContent = group ? 'Delete ' + selected.size + (selected.size === 1 ? ' page' : ' pages') : 'Delete dot';
  }
  update();
  const close = sheet(overlay, { modal: true, title: group ? group.name : 'Delete “' + titleOf(brain, paths[0]) + '”?',
    intro: group ? 'Choose the pages to delete from your Brain. The original files stay on disk.' : 'This removes the dot and its connections from your Brain.',
    body: group ? [choices, error] : [error], actions: [{ label: 'Cancel', run: shut => shut() }] });
  overlay.querySelector('.sheet .row').append(submit);
  submit.onclick = async () => {
    submit.disabled = true;
    try {
      await remove(new Map([...selected].map(path => [path, reviewed.get(path)])));
      close();
    } catch (err) {
      error.textContent = err.message;
      update();
    }
  };
}
