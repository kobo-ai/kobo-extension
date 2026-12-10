import { sourceList, sourcePath } from './deal-wiki.js';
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

export function setupDealReview(host, overlay, getBrain, { openPage, selectDeal }) {
  let deals = [];
  let connection;
  let viewingStage;
  let selected;
  const error = el('p', { class: 'error', role: 'alert' });
  const active = () => deals.find(d => d.id === selected);
  function pick(id, stageId) {
    selected = deals.find(d => d.id === id)?.id;
    viewingStage = stages.find(stage => stage.id === stageId)?.id;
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

    [...box.querySelectorAll('input, select, textarea')].find(node => node.getClientRects().length)?.focus();
  }

  function newDeal() {
    const name = el('input', { type: 'text', maxlength: 100, required: '' });
    form('New deal', [field('Deal name', name)], 'Create deal', async () => {
      const id = await createDeal(name.value);
      deals = await loadDeals(); openReview(id);
    });
  }

  function noteForm(deal, note) {
    const title = el('input', { type: 'text', required: '', maxlength: 200, placeholder: 'e.g. Founder call or pitch deck, slide 8' });
    const date = el('input', { type: 'date', required: '' });
    const url = el('input', { type: 'text', inputmode: 'url', autocapitalize: 'none', spellcheck: 'false', placeholder: 'example.com' });
    const body = el('textarea', { required: '', rows: 5 });
    const question = el('input', { type: 'text', maxlength: 500 });
    title.value = note?.title || ''; date.value = note?.date || today();
    body.value = note?.text || ''; url.value = note?.url || ''; question.value = note?.question || '';
    const fields = [];

    if (!note) {
      const brain = getBrain();
      const picker = el('select', {}, el('option', { value: '', text: 'Choose a saved page' }));

      for (const path of Object.keys(brain.files).sort().filter(p => !['README.md', 'AGENTS.md'].includes(p))) {
        picker.append(el('option', { value: path, text: path }));
      }

      picker.onchange = () => {
        const file = brain.files[picker.value];
        title.value = file ? titleOf(brain, picker.value) : '';
        body.value = file ? excerpt(file.text) : '';
        url.value = file?.text.match(/^Source URL: (https?:\/\/\S+)$/m)?.[1] || '';
        date.value = today(file?.updated ? new Date(file.updated) : new Date());
        check();
      };

      if (picker.options.length > 1) fields.push(el('details', { class: 'copy-source' }, el('summary', { text: 'Copy from brain' }), field('Brain page', picker)));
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

  function openReview(id, stageId) {
    pick(id, stageId);
    selectDeal();
    host.scrollTop = 0;
    host.querySelector('h1')?.focus({ preventScroll: true });
  }

  function board() {
    const lanes = stages.map(stage => {
      const members = deals.filter(deal => currentStage(deal) === stage);
      const cards = members.map(deal => el('li', {}, el('button', {
        type: 'button', class: 'pipeline-card', onclick: () => openReview(deal.id),
      }, el('strong', { text: deal.name }), el('small', {
        text: deal.notes.length + (deal.notes.length === 1 ? ' source' : ' sources'),
      }))));
      return el('section', { class: 'pipeline-lane', 'aria-label': stage.name },
        el('h2', {}, stage.name, el('span', { class: 'count', text: String(members.length) })),
        cards.length ? el('ul', {}, ...cards) : el('p', { class: 'muted', text: 'No deals' }));
    });
    return el('div', { class: 'pipeline-in' },
      el('header', { class: 'pipeline-head' }, el('h1', { tabindex: '-1', text: 'Deal pipeline' }), button('New deal', newDeal, true)),
      el('div', { class: 'pipeline-board' }, ...lanes));
  }

  function stagePicker(deal) {
    const select = el('select', { 'aria-label': 'Stage' }, ...stages.map(stage => el('option', { value: stage.id, text: stage.name })));
    select.value = currentStage(deal).id;
    select.onchange = async () => {
      viewingStage = undefined;
      try { await moveDeal(deal.id, select.value); }
      catch (err) {
        select.value = currentStage(deal).id;
        error.textContent = err.message;
      }
    };
    return field('Stage', select);
  }

  function stageFields(deal, stage) {
    const points = deal.points?.[stage.id] || {};
    const values = el('dl', { class: 'deal-points' });

    for (const name of stage.fields) {
      const point = points[name];
      const index = deal.notes.findIndex(note => note.id === point?.source);
      const value = el('dd', { text: point?.value || '—' });
      if (index >= 0) value.append(' ', el('button', { type: 'button', class: 'cite', text: '[S' + (index + 1) + ']', onclick: () => openPage(sourcePath(deal.id, point.source)) }));
      values.append(el('dt', { text: name }), value);
    }

    const label = stage === currentStage(deal) ? 'Edit fields' : 'Edit ' + stage.name + ' fields';
    return el('div', { class: 'stage-fields' }, values, button(label, () => editFields(deal, stage)));
  }

  function allFields(deal) {
    const current = currentStage(deal);
    const section = el('section', { class: 'review-section' },
      el('h2', { text: current.name + ' fields' }), stageFields(deal, current));
    for (const stage of stages.filter(item => item !== current)) {
      const expanded = stage.id === viewingStage;
      const summary = el('summary', { text: stage.name, 'data-stage': stage.id });
      summary.onclick = event => {
        event.preventDefault();
        viewingStage = expanded ? undefined : stage.id;
        selectDeal('replace');
        host.querySelector('[data-stage="' + stage.id + '"]').focus();
      };
      section.append(el('details', { class: 'stage-history', ...(expanded ? { open: '' } : {}) },
        summary, stageFields(deal, stage)));
    }
    return section;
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
    const deal = active();
    error.textContent = '';
    if (!deal) {
      host.replaceChildren(board(), error);
      return;
    }
    const inner = el('div', { class: 'wiki-in deal-in' },
      el('nav', { class: 'deal-trail', 'aria-label': 'Breadcrumb' },
        el('button', { type: 'button', class: 'trail-link', text: '← Pipeline', onclick: () => openReview() })),
      el('header', { class: 'dossier-head' },
        el('h1', { tabindex: '-1', text: deal.name }), stagePicker(deal)));
    const prep = el('section', { class: 'review-section' }, el('h2', { text: 'Next call' }));
    const notes = deal.notes;

    if (notes.length || Object.values(deal.points || {}).some(points => Object.keys(points).length)) prep.append(el('ul', { class: 'deal-questions' }, ...callQuestions(notes).map(q => el('li', { text: q }))),
      button('Export for Claude or ChatGPT', () => preview(deal)));
    else prep.append(el('p', { class: 'muted', text: 'Add a source to prepare your brief.' }));
    const evidence = el('section', { class: 'review-section' }, el('header', { class: 'evidence-heading' },
      el('h2', { text: 'Sources (' + notes.length + ')' }), button('Add source', () => noteForm(deal))));
    if (notes.length) evidence.append(sourceList(deal, openPage));

    prep.append(claude(deal));
    inner.append(evidence, allFields(deal), prep);
    inner.append(el('p', { class: 'muted', text: 'Shared files stay in the folder after disconnect or removal.' }),
      el('button', { type: 'button', class: 'quiet', text: 'Remove deal', onclick: () =>
        confirmRemoval('Remove ' + deal.name + ' and all its notes?', () => removeDeal(deal.id)) }));

    const stageFocused = host.contains(document.activeElement) && document.activeElement.matches('select[aria-label="Stage"]');
    host.replaceChildren(inner); inner.append(error);
    if (stageFocused) inner.querySelector('select[aria-label="Stage"]').focus({ preventScroll: true });
  }

  const refresh = async () => {
    [deals, connection] = await Promise.all([loadDeals(), chrome.storage.local.get(STATUS_KEY).then(data => data[STATUS_KEY])]);
    render();
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STATUS_KEY]) { connection = changes[STATUS_KEY].newValue; render(); }

    if (area === 'local' && changes[DEALS_KEY]) { deals = changes[DEALS_KEY].newValue || []; render(); }
  });

  return { refresh, render, pick, openReview, currentDeal: active, stageId: () => viewingStage, addSource: noteForm, editSource: noteForm, editFields,
    removeSource: (deal, note) => confirmRemoval('Remove “' + note.title + '” from ' + deal.name + '?', () => removeNote(deal.id, note.id)) };
}
