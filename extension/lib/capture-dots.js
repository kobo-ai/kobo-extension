import { titleOf, isTopic, display } from './brain.js';
import { el, sheet } from './ui.js';

const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

// A site's navigation often mentions the signed-in user. Only a clear page
// title or the selected passage itself can suggest where a capture belongs.
export function suggestParent(brain, pending, passage) {
  const title = normalize(pending.pageTitle || '').replace(/^\(\d+\)\s*/, '');
  const subject = title.split(/\s+[|–—-]\s+|\s*\|\s*/)[0];
  const entities = Object.keys(brain.files).filter(p => /^(people|projects|founders|investors)\//.test(p) || p === 'company.md');
  const matches = entities.filter(p => normalize(titleOf(brain, p)) === subject);
  if (matches.length) return matches.length === 1 ? matches[0] : '';
  if (pending.kind === 'page') return '';
  const quote = ' ' + normalize(passage).replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
  const mentions = entities.filter(p => {
    const name = normalize(titleOf(brain, p)).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return name.includes(' ') && quote.includes(' ' + name + ' ');
  });
  return mentions.length === 1 ? mentions[0] : '';
}

export function dotChoices(brain, index) {
  const list = [];
  for (const path of Object.keys(brain.files)) {
    if (path === 'README.md') continue;
    const label = titleOf(brain, path);
    const folder = display(path.split('/')[0]);
    const category = folder === 'ai' ? 'AI' : folder.charAt(0).toUpperCase() + folder.slice(1);
    const kind = isTopic(path) ? 'Topic' : path.includes('/') ? category : 'Page';
    list.push({ path, label, kind });
  }
  for (const [path, page] of index.pages) {
    list.push({ path, label: page.label, kind: page.note ? page.deal.name + ' · Source' : 'Deal', dealId: page.note ? null : page.deal.id });
  }
  list.sort((a,b) => a.label.localeCompare(b.label));
  return new Map(list.map(item => [item.path, item]));
}

// Keep identity separate from the display name. Search can never accidentally
// turn typed text into a new destination or silently choose the first result.
export function chooseCaptureDots(overlay, items, parent, links, apply) {
  const multiple = !!links;
  const chosen = new Set(links);
  const search = el('input', { type: 'search', placeholder: 'Name or category', autocomplete: 'off' });
  const list = el('div', { class: 'dot-choices capture-choices' });
  const empty = el('p', { class: 'muted', text: 'No matching dots.' });
  const choices = [...items.values()].filter(item => !multiple || item.path !== parent);
  if (!multiple) choices.unshift({ path: '', label: 'Brain', kind: 'Top level' });
  const counts = new Map();
  for (const item of choices) counts.set(item.label, (counts.get(item.label) || 0) + 1);
  const rows = choices.map(({ path, label, kind, dealId }) => {
    const detail = counts.get(label) > 1 && path && !path.startsWith('@deals/') ? path : kind;
    const name = el('span', { text: label });
    const meta = el('small', { class: 'muted', text: dealId && !multiple ? 'Deal · Save as source' : detail });
    let row;
    if (multiple) {
      const input = el('input', { type: 'checkbox', 'aria-label': label });
      input.checked = chosen.has(path);
      input.onchange = () => {
        if (input.checked) chosen.add(path); else chosen.delete(path);
        done.textContent = chosen.size ? 'Done (' + chosen.size + ')' : 'Done';
      };
      row = el('label', {}, input, name, meta);
    } else {
      row = el('button', { type: 'button', 'aria-pressed': String(parent === path),
        onclick: () => { close(); apply(path); } }, name, meta);
    }
    list.append(row);
    return { row, match: normalize(label + ' ' + kind + ' ' + detail) };
  });
  function filter() {
    const query = normalize(search.value);
    for (const { row, match } of rows) row.hidden = !match.includes(query);
    empty.hidden = rows.some(({ row }) => !row.hidden);
    list.scrollTop = 0;
  }
  search.oninput = filter;
  search.onkeydown = event => {
    if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const first = list.querySelector('button:not([hidden]), label:not([hidden]) input');
    if (event.key === 'Enter' && !multiple) first?.click();
    else first?.focus();
  };
  filter();
  const close = sheet(overlay, { modal: true, title: multiple ? 'Also link to' : 'Save under',
    body: [el('label', { class: 'field' }, 'Find dots', search), list, empty],
    actions: [...(multiple ? [{ label: 'Done', primary: true, run: shut => { shut(); apply([...chosen]); } }] : []),
      { label: 'Cancel', run: shut => shut() }] });
  const done = overlay.querySelector('.primary');
  search.focus();
}
