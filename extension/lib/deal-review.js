import { dealTrail, sourceList, sourcePath } from './deal-wiki.js';
import { STATUS_KEY, connectFolder, disconnectFolder } from './deal-folder.js';
import { el, download, sheet } from './ui.js';
import { scanText } from './scan.js';
import { slug, today, titleOf } from './brain.js';
import { callBrief, callQuestions, createDeal, DEALS_KEY, loadDeals, removeDeal, removeNote, saveDealNote, currentStage, stages, moveDeal, saveStageFields } from './deals.js';

const button = (label, action, primary = false) => el('button', { type: 'button', class: primary ? 'btn primary' : 'btn', onclick: action, text: label });
const field = (label, control) => el('label', { class: 'field' }, label, control);

// Brain pages can contain generated links to people and projects outside this deal.
function excerpt(text) {
  const linksOnly = /^\s*(?:- Links:\s*)?\[\[[^[\]\n]+\]\](?:\s*·\s*\[\[[^[\]\n]+\]\])*\s*$/;

  return text.split('\n').filter(line => !/^## Links\s*$/i.test(line) && !linksOnly.test(line)).join('\n').trim();
}

export function setupDealReview(host, overlay, getBrain, { openPage, selectDeal, showBrain }) {
  let deals = [];
  let connection;
  let viewingStage;
  let selected = localStorage.getItem('kobo.selectedDeal');
  const error = el('p', { class: 'error', role: 'alert' });
  const active = () => deals.find(d => d.id === selected);
  function pick(id, stageId) {
    selected = deals.find(d => d.id === id)?.id || deals[0]?.id;
    viewingStage = stages.find(stage => stage.id === stageId)?.id;
    if (selected) localStorage.setItem('kobo.selectedDeal', selected);
    render();
  }

  function form(title, fields, label, save) {
    const message = el('p', { class: 'error', role: 'alert' });
    const submit = el('button', { type: 'submit', class: 'btn primary', text: label });
    const box = el('form', { class: 'stack' }, ...fields, message, el('div', { class: 'row' }, submit, button('Cancel', () => close())));
    const close = sheet(overlay, { modal: true, title, body: [box] });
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
      deals = await loadDeals(); pick(id); selectDeal();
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

      fields.push(field('Brain page', picker), el('p', { class: 'muted', text: 'Only the excerpt you save is copied.' }));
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
      field('Note or excerpt', body), field('Next-call question (optional)', question), warning);
    form((note ? 'Edit source' : 'Add source') + ' · ' + deal.name, fields, 'Save to deal', () =>
      saveDealNote(deal.id, { id: note?.id, pageTitle: note?.pageTitle, title: title.value, date: date.value, url: url.value.trim(), text: body.value, question: question.value }, keep.checked));
  }

  function editFields(deal, stage = currentStage(deal)) {
    const points = deal.points?.[stage.id] || {};
    const controls = [];
    const fields = [];

    for (const name of stage.fields) {
      const input = el('textarea', { rows: 2, maxlength: 3000 });
      const source = el('select', { 'aria-label': name + ' source' }, el('option', { value: '', text: 'No linked source' }));

      for (const [i, note] of deal.notes.entries()) {
        source.append(el('option', { value: note.id, text: '[S' + (i + 1) + '] ' + note.title }));
      }

      input.value = points[name]?.value || '';
      source.value = points[name]?.source || '';
      controls.push({ name, input, source });
      fields.push(field(name, input), field(name + ' source', source));
    }

    form(stage.name + ' · ' + deal.name, fields, 'Save fields', () => {
      const edits = {};

      for (const { name, input, source } of controls) {
        if (input.value !== (points[name]?.value || '') || source.value !== (points[name]?.source || '')) {
          edits[name] = { value: input.value, source: source.value };
        }
      }

      return saveStageFields(deal.id, stage, edits);
    });
  }

  function pipeline(deal) {
    const current = currentStage(deal);
    const stage = stages.find(item => item.id === viewingStage) || current;
    const points = deal.points?.[stage.id] || {};
    const steps = el('div', { class: 'deal-stages', 'aria-label': 'Investment stages' });

    for (const item of stages) {
      const step = button(item.name, () => {
        viewingStage = item.id;
        selectDeal();
        host.querySelector('.deal-stages [aria-pressed=true]')?.focus();
      });
      step.setAttribute('aria-pressed', String(stage === item));

      if (item === current) step.setAttribute('aria-current', 'step');
      steps.append(step);
    }

    const values = el('dl', { class: 'deal-points' });

    for (const name of stage.fields) {
      const point = points[name];
      const index = deal.notes.findIndex(note => note.id === point?.source);
      const value = el('dd', { text: point?.value || '—' });
      if (index >= 0) value.append(' ', el('button', { type: 'button', class: 'cite', text: '[S' + (index + 1) + ']', onclick: () => openPage(sourcePath(deal.id, point.source)) }));
      values.append(el('dt', { text: name }), value);
    }

    return el('section', { class: 'review-section' }, el('h2', { text: 'Current stage · ' + current.name }), steps,
      stage === current ? null : el('h3', { text: stage.name + ' fields' }), values, el('div', { class: 'row' }, button('Edit fields', () => editFields(deal, stage)),
        stage === current ? null : button('Move to ' + stage.name, async () => {
          try { await moveDeal(deal.id, stage.id); } catch (err) { error.textContent = err.message; }
        })));
  }

  function claude(deal) {
    const own = connection?.id === deal.id;
    const other = connection && !own;
    const actions = el('div', { class: 'row' });

    const choose = button(own ? 'Choose folder again' : 'Choose deal folder', async () => {
      try { await connectFolder(deal.id); } catch (err) { if (err.name !== 'AbortError') error.textContent = err.message; }
    }, !own);

    choose.disabled = Boolean(other) || !window.showDirectoryPicker;
    actions.append(choose);

    if (own) {
      actions.append(button('Disconnect folder', async () => {
        try { await disconnectFolder(deal.id); } catch (err) { error.textContent = err.message; }
      }));
    }

    const hint = other ? 'Disconnect ' + (deals.find(item => item.id === connection.id)?.name || 'the connected deal') + ' before sharing this deal.'
      : 'Choose a folder for ' + deal.name + '. KOBO keeps its call brief and sources current there.';

    const state = own && (connection.error || 'Updated ' + new Date(connection.updated).toLocaleString() + ' in ' + connection.folder + '.');

    return el('section', { class: 'deal-claude' }, el('h3', { text: 'Use in Claude Desktop' }),
      el('p', { text: state || hint }), actions,
      el('details', own ? { open: '' } : {}, el('summary', { text: 'Set up Claude Desktop' }),
        el('p', {}, el('a', { href: 'assets/deal-review.mcpb', download: 'KOBO Deal Review.mcpb', text: 'Download the deal connector' }),
          ', open it in Claude Desktop and select the same folder. Install it once.'),
        el('p', { text: 'Enable KOBO Deal Review in Claude. Ask “Prepare my next founder call.”' })));
  }

  function preview(deal) {
    const brief = callBrief(deal);
    sheet(overlay, { modal: true, title: 'Export next-call brief', intro: 'Download this brief and attach it in Claude or ChatGPT.',
      body: [el('pre', { class: 'deal-preview', text: brief }), el('div', { class: 'row' },
        el('a', { href: 'https://claude.ai/new', target: '_blank', rel: 'noreferrer', text: 'Open Claude' }),
        el('a', { href: 'https://chatgpt.com/', target: '_blank', rel: 'noreferrer', text: 'Open ChatGPT' }))], actions: [
        { label: 'Download brief (.txt)', primary: true, run: () => download(new Blob([brief], { type: 'text/plain;charset=utf-8' }), slug(deal.name) + '-next-call.txt') },
        { label: 'Close', run: close => close() },
      ] });
  }

  function confirmRemoval(title, action) {
    const message = el('p', { class: 'error', role: 'alert' });
    sheet(overlay, { modal: true, title, body: [message], actions: [{ label: 'Cancel', run: close => close() },
      { label: 'Remove', run: async close => { try { await action(); close(); } catch (err) { message.textContent = err.message; } } }] });
  }

  function render() {
    if (!active()) { selected = deals[0]?.id; viewingStage = null; }
    const deal = active();
    const inner = el('div', { class: 'wiki-in deal-in' }, el('h1', { text: 'Deal review' }));
    error.textContent = '';

    if (!deal) {
      inner.append(el('p', { text: 'Add a deal to collect sources and plan your next call.' }), button('New deal', newDeal, true));
    } else {
      const picker = el('select', { 'aria-label': 'Selected deal' }, ...deals.map(d => el('option', { value: d.id, text: d.name })));
      picker.value = deal.id; picker.onchange = () => { pick(picker.value); selectDeal(); };
      inner.prepend(dealTrail(deal, 'Review', openPage, showBrain));
      inner.append(el('div', { class: 'row deal-picker' }, field('Deal', picker), button('New deal', newDeal)),
        pipeline(deal));
      const prep = el('section', { class: 'review-section' }, el('h2', { text: 'Next call' }));
      const notes = deal.notes;

      if (notes.length || Object.values(deal.points || {}).some(points => Object.keys(points).length)) prep.append(el('ul', { class: 'deal-questions' }, ...callQuestions(notes).map(q => el('li', { text: q }))),
        button('Export for Claude or ChatGPT', () => preview(deal)));
      else prep.append(el('p', { class: 'muted', text: 'Add a source to prepare your brief.' }));
      const copyPage = button('Copy from brain', () => noteForm(deal, null, true));
      copyPage.disabled = !Object.keys(getBrain().files).some(p => !['README.md', 'AGENTS.md'].includes(p));
      const evidence = el('section', { class: 'review-section' }, el('h2', { text: 'Sources (' + notes.length + ')' }),
        el('div', { class: 'row' }, button('Add source', () => noteForm(deal)), copyPage));

      if (notes.length) evidence.append(sourceList(deal, openPage));

      prep.append(claude(deal));
      inner.append(evidence, prep);
      inner.append(el('p', { class: 'muted', text: 'Shared files stay in the folder after disconnect or removal.' }),
        el('button', { type: 'button', class: 'quiet', text: 'Remove deal', onclick: () =>
          confirmRemoval('Remove ' + deal.name + ' and all its notes?', () => removeDeal(deal.id)) }));
    }

    host.replaceChildren(inner); inner.append(error);
  }

  const refresh = async () => {
    [deals, connection] = await Promise.all([loadDeals(), chrome.storage.local.get(STATUS_KEY).then(data => data[STATUS_KEY])]);
    render();
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STATUS_KEY]) { connection = changes[STATUS_KEY].newValue; render(); }

    if (area === 'local' && changes[DEALS_KEY]) { deals = changes[DEALS_KEY].newValue || []; render(); }
  });

  return { refresh, render, pick, currentDeal: active, stageId: () => viewingStage, addSource: noteForm, editSource: noteForm, editFields,
    removeSource: (deal, note) => confirmRemoval('Remove “' + note.title + '” from ' + deal.name + '?', () => removeNote(deal.id, note.id)) };
}
