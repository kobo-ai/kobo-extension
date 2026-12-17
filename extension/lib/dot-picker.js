import { titleOf, isTopic } from './brain.js';
import { dotMap, neighbors } from './dot-links.js';
import { el, sheet } from './ui.js';

export function pickDots(overlay, brain, index, path, save) {
  const title = p => index.pages.get(p)?.label || titleOf(brain, p);
  const { paths, parents, edges } = dotMap(brain, index);
  const linked = new Set(neighbors(edges, path));
  const ancestors = new Set();
  for (let p = path; p; p = parents.get(p)) ancestors.add(p);
  const search = el('input', { type: 'search', autocomplete: 'off', placeholder: 'Name or category' });
  const nest = el('input', { type: 'checkbox' });
  const list = el('div', { class: 'dot-choices' });
  const empty = el('p', { class: 'muted' });
  const error = el('p', { role: 'alert', class: 'error' });
  const submit = el('button', { type: 'button', class: 'btn primary' });
  const selected = new Set();
  const choices = [];
  for (const p of [...paths].filter(p => p !== path).sort((a,b) => title(a).localeCompare(title(b)))) {
    const page = index.pages.get(p);
    const kind = page?.note ? page.deal.name + ' · Source' : page ? 'Deal' :
      isTopic(p) ? 'Topic' : p.includes('/') ? p.split('/')[0] : 'Page';
    const input = el('input', { type: 'checkbox', 'aria-label': title(p) });
    const row = el('label', { title: page ? kind : p }, input, el('span', { text: title(p) }), el('small', { class: 'muted', text: kind }));
    choices.push({ p, row, input, match: (title(p) + ' ' + kind).toLowerCase() });
    list.append(row);
    input.onchange = () => {
      if (input.checked) selected.add(p); else selected.delete(p);
      update();
    };
  }
  function update() {
    const query = search.value.toLowerCase().trim();
    let count = 0;
    for (const { p, row, input, match } of choices) {
      const unavailable = nest.checked ? ancestors.has(p) || parents.get(p) === path : linked.has(p);
      if (unavailable) { selected.delete(p); input.checked = false; }
      row.hidden = unavailable || !match.includes(query);
      if (!row.hidden) count++;
    }
    empty.hidden = count > 0;
    empty.textContent = query ? 'No matching dots.' : nest.checked ? 'No other dots can go here.' : 'No unlinked dots. Add a child or move an existing dot here.';
    submit.disabled = selected.size === 0;
    submit.textContent = (nest.checked ? 'Move' : 'Link') + (selected.size ? ' ' + selected.size : '') + (selected.size === 1 ? ' dot' : ' dots');
  }
  search.oninput = nest.onchange = update;
  const close = sheet(overlay, { modal: true, title: 'Link to ' + title(path),
    body: [el('label', { class: 'field' }, 'Find dots', search),
      el('label', { class: 'nest-option' }, nest, 'Move selected dots under ' + title(path)), list, empty, error],
    actions: [{ label: 'Cancel', run: shut => shut() }] });
  overlay.querySelector('.sheet .row').prepend(submit);
  submit.onclick = async () => {
    submit.disabled = true;
    try {
      await save([...selected], nest.checked);
      close();
    } catch (err) { error.textContent = err.message; update(); }
  };
  update();
  search.focus();
}
