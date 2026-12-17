import { el, renderFile, sheet, download } from './ui.js';
import { currentStage, stageSummary } from './deals.js';
import { titleOf, sourceURL } from './brain.js';
import { dotMap, neighbors } from './dot-links.js';

const action = (text, onclick, style = 'ghost') => el('button', { type: 'button', class: style, text, onclick });
const groupNames = { 'people.md': 'People', 'tools.md': 'Tools', 'ai.md': 'AI', 'departments.md': 'Departments' };

export function brainSidebar(list, brain, index, path, actions) {
  const page = index.pages.get(path);
  const title = key => index.pages.get(key)?.label || titleOf(brain, key);
  const go = key => actions.select(key);
  const section = el('li', { class: 'inspector' });
  list.append(section);
  let rows;
  const { parents, edges } = dotMap(brain, index);
  if (!path || path === 'README.md') {
    const pages = Object.keys(brain.files).filter(p => p !== 'README.md');
    const groups = pages.filter(p => groupNames[p]);
    const recent = pages.filter(p => !groups.includes(p)).sort((a, b) => brain.files[b].updated - brain.files[a].updated);
    rows = [...groups, ...[...index.pages.values()].filter(p => !p.note).map(p => p.path), ...recent];
    section.append(el('h3', { class: 'eyebrow', text: 'Overview' }));
  } else {
    const head = el('div', { class: 'section-head' }, action('← Overview', () => go(null), 'quiet'));
    section.append(head);
    const parent = parents.get(path);
    if (parent) section.append(action('↑ ' + title(parent), () => go(parent), 'quiet branch-parent'));
    section.append(el('h2', { text: title(path) }));
    const tools = el('div', { class: 'row point-actions' });
    if (page) {
      const { deal, note } = page;
      section.append(el('p', { class: 'muted', text: note ? deal.name + ' · ' + note.date : currentStage(deal).name }));
      if (note) {
        section.append(el('p', { class: 'point-content', text: note.text }));
        const url = sourceURL(note.url);
        if (url) section.append(el('a', { class: 'quiet', href: url, target: '_blank', rel: 'noreferrer', text: 'Original ↗' }));
        tools.append(action('Edit', () => actions.editSource(deal, note)), action('Remove', () => actions.removeSource(deal, note), 'ghost danger'));
      } else {
        const summary = stageSummary(deal).split('\n').slice(1).join('\n').trim();
        if (summary) section.append(el('p', { class: 'point-content', text: summary }));
        tools.append(action('+ Add source', () => actions.editSource(deal)));
      }
      tools.append(action(note ? 'Open source' : 'Open deal', () => actions.open(path), 'quiet'));
    } else {
      const text = brain.files[path].text.replace(/^# [^\n]*\n?/, '').replace(/^## (?:Notes|Links)\s*$/gm, '')
        .replace(/^(?:- (?:Links: )?)?\[\[[^\n]+\]\]\s*$/gm, '').trim();
      if (text) {
        const body = renderFile(path, text, { exists: p => Object.hasOwn(brain.files, p), onOpen: go });
        body.firstElementChild.remove();
        body.classList.add('point-content');
        section.append(body);
      }
      tools.append(action('Edit', () => actions.edit(path)), action('Delete', () => actions.remove([path]), 'ghost danger'),
        action('Open in Wiki', () => actions.open(path), 'quiet'));
    }
    const label = path === 'people.md' ? 'Add teammate' : 'Add child';
    rows = neighbors(edges, path).filter(p => p !== parent);
    rows.sort((a,b) => Number(parents.get(b) === path) - Number(parents.get(a) === path));
    section.append(tools, el('div', { class: 'row branch-actions' },
      action('+ ' + label, () => actions.add({ parent: path, type: path === 'people.md' ? 'person' : 'note' })),
      action('Link existing', () => actions.link(path))));
    if (rows.length) section.append(el('h3', { class: 'eyebrow', text: 'Connections · ' + rows.length }));
  }
  for (const key of rows) {
    const item = index.pages.get(key);
    const meta = path && parents.get(key) === path ? 'Child' : item && !item.note ? currentStage(item.deal).name : '';
    list.append(el('li', {}, el('button', { type: 'button', class: 'file-row point-row', onclick: () => go(key) },
      el('b', { text: title(key) }), el('span', { text: meta || '›', 'aria-hidden': meta ? 'false' : 'true' }))));
  }
}

export function exportPages(overlay, brain) {
  const choices = el('div', { class: 'remove-choices' });
  const selected = new Set();
  for (const path of Object.keys(brain.files).sort()) {
    if (path === 'README.md') continue;
    const input = el('input', { type: 'checkbox' });
    input.onchange = () => {
      if (input.checked) selected.add(path); else selected.delete(path);
      save.disabled = !selected.size;
    };
    const title = titleOf(brain, path);
    input.setAttribute('aria-label', title);
    choices.append(el('label', {}, input, title, el('small', { class: 'muted', 'aria-hidden': 'true', text: path })));
  }
  const save = action('Download text', () => {
    const text = [...selected].map(path => brain.files[path].text).join('\n\n---\n\n');
    download(new Blob([text], { type: 'text/plain;charset=utf-8' }), 'KOBO-notes.txt');
    close();
  }, 'btn primary');
  save.disabled = true;
  const close = sheet(overlay, { modal: true, title: 'Export for ChatGPT or Copilot',
    intro: 'Choose pages to include, then attach the file in your chat. Review any private details and links first.', body: [choices, save],
    actions: [{ label: 'Cancel', run: close => close() }] });
}
