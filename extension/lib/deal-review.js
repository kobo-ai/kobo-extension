import { el, download, sheet } from './ui.js';
import { scanText } from './scan.js';
import { slug, today, titleOf } from './brain.js';
import { callBrief, callQuestions, createDeal, DEALS_KEY, loadDeals, removeDeal, removeNote, saveDealNote } from './deals.js';

const button = (label, action, primary = false) => el('button', { type: 'button', class: primary ? 'btn primary' : 'btn', onclick: action, text: label });
const field = (label, control) => el('label', { class: 'field' }, label, control);

// Brain pages can contain generated links to people and projects outside this deal.
function excerpt(text) {
  const linksOnly = /^\s*(?:- Links:\s*)?\[\[[^\[\]\n]+\]\](?:\s*·\s*\[\[[^\[\]\n]+\]\])*\s*$/;
  return text.split('\n').filter(line => !/^## Links\s*$/i.test(line) && !linksOnly.test(line)).join('\n').trim();
}

export function setupDealReview(host, overlay, getBrain) {
  let deals = [];
  let selected = localStorage.getItem('kobo.selectedDeal');
  const error = el('p', { class: 'error', role: 'alert' });
  const active = () => deals.find(d => d.id === selected);
  const pick = id => { selected = id; localStorage.setItem('kobo.selectedDeal', id); render(); };

  function form(title, fields, label, save) {
    const message = el('p', { class: 'error', role: 'alert' });
    const submit = el('button', { type: 'submit', class: 'btn primary', text: label });
    const box = el('form', { class: 'stack' }, ...fields, message, el('div', { class: 'row' }, submit, button('Cancel', () => close())));
    const close = sheet(overlay, { title, body: [box] });
    box.onsubmit = async e => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      try { await save(); close(); } catch (err) { message.textContent = err.message; }
      finally { submit.disabled = false; }
    };
    box.querySelector('input, select, textarea')?.focus();
  }

  function newDeal() {
    const name = el('input', { type: 'text', maxlength: 100, required: '' });
    form('New deal', [field('Deal name', name)], 'Create deal', async () => {
      const id = await createDeal(name.value);
      deals = await loadDeals(); pick(id);
    });
  }

  function noteForm(deal, note, fromBrain = false) {
    const title = el('input', { type: 'text', required: '', maxlength: 200, placeholder: 'e.g. Founder call or pitch deck, slide 8' });
    const date = el('input', { type: 'date', required: '' });
    const url = el('input', { type: 'url', placeholder: 'https://…' });
    const body = el('textarea', { required: '', rows: 5 });
    const question = el('input', { type: 'text', maxlength: 500 });
    title.value = note?.title || ''; date.value = note?.date || today();
    body.value = note?.text || ''; url.value = note?.url || ''; question.value = note?.question || '';
    const fields = [];
    if (fromBrain) {
      const brain = getBrain();
      const picker = el('select', { required: '' }, el('option', { value: '', text: 'Choose a saved page' }));
      for (const path of Object.keys(brain.files).sort().filter(p => !['README.md', 'AGENTS.md'].includes(p))) {
        picker.append(el('option', { value: path, text: path }));
      }
      picker.onchange = () => {
        const file = brain.files[picker.value];
        title.value = file ? titleOf(brain, picker.value) : '';
        body.value = file ? excerpt(file.text) : '';
        url.value = file?.text.match(/^Source URL: (https?:\/\/\S+)$/m)?.[1] || '';
        date.value = today(file?.updated ? new Date(file.updated) : new Date());
      };
      fields.push(field('Brain page', picker), el('p', { class: 'muted', text: 'Review the excerpt below. Only the text you save is copied into this deal.' }));
    }
    const keep = el('input', { type: 'checkbox' });
    const warning = el('div', { class: 'stack', hidden: '' });
    const reason = el('p', { class: 'muted' });
    const choice = el('label', {}, keep, ' Keep the flagged wording');
    warning.append(reason, choice);
    const check = () => {
      const flags = [title, body, question].flatMap(control => scanText(control.value).findings);
      const hasWording = flags.some(f => f.kind === 'instruction');
      warning.hidden = !flags.length; choice.hidden = !hasWording; keep.checked = false;
      reason.textContent = [...new Set(flags.map(f => f.label))].join(' · ') + '. Flagged content is removed by default.';
    };
    for (const control of [title, body, question]) control.addEventListener('input', check);
    if (fromBrain) fields[0].addEventListener('change', check);
    check();
    fields.push(field('Source name', title), field('Source date', date), field('Source URL (optional)', url),
      field('Deal note or excerpt', body), field('Question for the next call (optional)', question), warning);
    form((note ? 'Edit note' : 'Add source') + ' · ' + deal.name, fields, 'Save to deal', () =>
      saveDealNote(deal.id, { id: note?.id, pageTitle: note?.pageTitle, title: title.value, date: date.value, url: url.value.trim(), text: body.value, question: question.value }, keep.checked));
  }

  function preview(deal) {
    const brief = callBrief(deal);
    sheet(overlay, { title: 'Export next-call brief', intro: 'Review the complete file below, then attach it in Claude or ChatGPT.',
      body: [el('pre', { class: 'deal-preview', text: brief }), el('div', { class: 'row' },
        el('a', { href: 'https://claude.ai/new', target: '_blank', rel: 'noreferrer', text: 'Open Claude' }),
        el('a', { href: 'https://chatgpt.com/', target: '_blank', rel: 'noreferrer', text: 'Open ChatGPT' }))], actions: [
        { label: 'Download brief (.txt)', primary: true, run: () => download(new Blob([brief], { type: 'text/plain;charset=utf-8' }), slug(deal.name) + '-next-call.txt') },
        { label: 'Close', run: close => close() },
      ] });
  }

  function confirmRemoval(title, action) {
    sheet(overlay, { title, actions: [{ label: 'Cancel', run: close => close() },
      { label: 'Remove', run: async close => { try { await action(); close(); } catch (err) { close(); error.textContent = err.message; } } }] });
  }

  function render() {
    if (!active()) selected = deals[0]?.id;
    const deal = active();
    const inner = el('div', { class: 'wiki-in deal-in' }, el('h1', { text: 'Deal review' }));
    error.textContent = '';
    if (!deal) {
      inner.append(el('p', { text: 'Collect the sources for one company and prepare questions for your next founder call.' }), button('New deal', newDeal, true));
    } else {
      const picker = el('select', { 'aria-label': 'Selected deal' }, ...deals.map(d => el('option', { value: d.id, text: d.name })));
      picker.value = deal.id; picker.onchange = () => pick(picker.value);
      inner.append(el('div', { class: 'row deal-picker' }, field('Deal', picker), button('New deal', newDeal)),
        el('h2', { text: 'Next call prep' }));
      const notes = deal.notes;
      if (notes.length) inner.append(el('ul', { class: 'deal-questions' }, ...callQuestions(notes).map(q => el('li', { text: q }))),
        button('Export for Claude or ChatGPT', () => preview(deal), true));
      else inner.append(el('p', { class: 'muted', text: 'Add your first source to prepare a call brief.' }));
      const copyPage = button('Copy from brain', () => noteForm(deal, null, true));
      copyPage.disabled = !Object.keys(getBrain().files).some(p => !['README.md', 'AGENTS.md'].includes(p));
      inner.append(el('h3', { text: 'Notes and sources (' + notes.length + ')' }),
        el('div', { class: 'row' }, button('Add source', () => noteForm(deal)), copyPage));
      for (const [i, note] of notes.entries()) {
        inner.append(el('details', { class: 'deal-note' }, el('summary', { text: '[S' + (i + 1) + '] ' + note.title + ' · ' + note.date }),
          el('p', { class: 'deal-text', text: note.text }), note.url ? el('a', { href: note.url, target: '_blank', rel: 'noreferrer', text: note.url }) : null,
          el('div', { class: 'row' }, button('Edit note', () => noteForm(deal, note)),
            button('Remove note', () => confirmRemoval('Remove this note from ' + deal.name + '?', () => removeNote(deal.id, note.id))))));
      }
      inner.append(el('p', { class: 'muted', text: 'Deal notes stay in this browser. The file you download contains only this deal.' }),
        el('button', { type: 'button', class: 'quiet', text: 'Remove deal', onclick: () =>
          confirmRemoval('Remove ' + deal.name + ' and all its notes?', () => removeDeal(deal.id)) }));
    }
    host.replaceChildren(inner); inner.append(error);
  }
  const refresh = async () => { deals = await loadDeals(); render(); };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[DEALS_KEY]) { deals = changes[DEALS_KEY].newValue || []; render(); }
  });
  return refresh;
}
