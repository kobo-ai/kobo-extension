import { suggestionsFor } from './deal-insights.js';
import { dealPath, sourceList, sourcePath, sourceWiki } from './deal-wiki.js';
import { el, download, sheet } from './ui.js';
import { scanText } from './scan.js';
import { slug, today, titleOf } from './brain.js';
import { callBrief, callQuestions, createDeal, loadDeals, removeDeal, removeNote, saveDealNote, currentStage, stages, moveDeal, saveStageFields } from './deals.js';

const button = (label, action, primary = false) => el('button', { type: 'button', class: primary ? 'btn primary' : 'btn', onclick: action, text: label });
const field = (label, control) => el('label', { class: 'field' }, label, control);

// Brain pages can contain generated links to people and projects outside this deal.
function excerpt(text) {
  const linksOnly = /^\s*(?:- Links:\s*)?\[\[[^[\]\n]+\]\](?:\s*·\s*\[\[[^[\]\n]+\]\])*\s*$/;

  return text.split('\n').filter(line => !/^## Links\s*$/i.test(line) && !linksOnly.test(line)).join('\n').trim();
}

export function setupDealReview(host, overlay, getBrain, { openPage, selectDeal, showBrain, sourcePage }) {
  let deals = [];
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

      for (const note of deal.notes) {
        source.append(el('option', { value: note.id, text: '[S' + note.number + '] ' + note.title }));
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

  function openReview(id, stageId, mode) {
    pick(id, stageId);
    selectDeal(mode);
    host.scrollTop = 0;
    host.querySelector('h1')?.focus({ preventScroll: true });
  }

  function board() {
    let draggedCard;
    let dropLane;
    function highlight(lane) {
      if (dropLane === lane) return;
      dropLane?.classList.remove('drop-target');
      dropLane = lane;
      dropLane?.classList.add('drop-target');
    }
    function endDrag() {
      highlight(null);
      draggedCard?.classList.remove('dragging');
      draggedCard = null;
    }
    const lanes = stages.map(stage => {
      const members = deals.filter(deal => currentStage(deal) === stage);
      const cards = members.map(deal => el('li', {}, el('button', {
        type: 'button', class: 'pipeline-card', draggable: 'true', 'data-deal-id': deal.id,
        onclick: () => openReview(deal.id),
        ondragstart(event) {
          draggedCard = event.currentTarget;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('application/x-kobo-pipeline-card', 'move');
          draggedCard.classList.add('dragging');
        },
        ondragend: endDrag,
      }, el('strong', { text: deal.name }), el('small', {
        text: deal.notes.length + (deal.notes.length === 1 ? ' source' : ' sources'),
      }))));
      return el('section', { class: 'pipeline-lane', 'aria-label': stage.name,
        ondragover(event) {
          const lane = event.currentTarget;
          if (!draggedCard || lane.contains(draggedCard)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          highlight(lane);
        },
        ondragleave(event) {
          if (dropLane === event.currentTarget && !dropLane.contains(event.relatedTarget)) highlight(null);
        },
        async ondrop(event) {
          if (!draggedCard || event.currentTarget.contains(draggedCard)) return;
          event.preventDefault();
          const id = draggedCard.dataset.dealId;
          endDrag();
          try { await moveDeal(id, stage.id); }
          catch (err) { error.textContent = err.message; }
        },
      },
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

  function stageFields(deal, stage, suggestions) {
    const points = deal.points?.[stage.id] || {};
    const values = el('dl', { class: 'deal-points' });

    for (const name of stage.fields) {
      const point = points[name];
      const source = deal.notes.find(note => note.id === point?.source);
      const matches = suggestions.get(name) || [];
      const value = el('dd', { text: point?.value || (matches.length ? '' : '—') });
      if (source) value.append(' ', el('button', { type: 'button', class: 'cite', text: '[S' + source.number + ']', onclick: () => openPage(sourcePath(deal.id, point.source)) }));
      if (matches.length) value.append(el('span', { class: 'suggestion-label', text: matches.length > 1 ? 'Compare sources' : 'Suggested from source' }));
      for (const { note, value: draft, quote } of matches) {
        const use = button('Use', async () => {
          use.disabled = true;
          try { await saveStageFields(deal.id, stage, { [name]: { source: note.id, value: draft } }, note); }
          catch (err) { use.disabled = false; warning.textContent = err.message; }
        });
        use.setAttribute('aria-label', 'Use ' + name + ' from S' + note.number);
        const warning = el('span', { class: 'error', role: 'alert' });
        value.append(el('div', { class: 'suggestion' },
          el('div', { class: 'row' }, el('strong', { text: draft }),
            el('button', { class: 'cite', type: 'button', text: '[S' + note.number + ']',
              'aria-label': 'View evidence from ' + note.title, onclick: () => openPage(sourcePath(deal.id, note.id)) }), use),
          el('q', { text: quote }), warning));
      }
      values.append(el('dt', { text: name }), value);
    }

    const label = stage === currentStage(deal) ? 'Edit fields' : 'Edit ' + stage.name + ' fields';
    return el('div', { class: 'stage-fields' }, values, button(label, () => editFields(deal, stage)));
  }

  function allFields(deal) {
    const current = currentStage(deal);
    const suggestions = suggestionsFor(deal, stages);
    const section = el('section', { class: 'review-section' },
      el('h2', { text: current.name + ' fields' }), stageFields(deal, current, suggestions));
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
        summary, stageFields(deal, stage, suggestions)));
    }
    return section;
  }

  function preview(deal) {
    const brief = callBrief(deal);
    sheet(overlay, { modal: true, title: 'Export next-call brief', intro: 'Download this brief and attach it in Claude, ChatGPT or Copilot.',
      body: [el('pre', { class: 'deal-preview', text: brief }), el('div', { class: 'row' },
        el('a', { href: 'https://claude.ai/new', target: '_blank', rel: 'noreferrer', text: 'Open Claude' }),
        el('a', { href: 'https://chatgpt.com/', target: '_blank', rel: 'noreferrer', text: 'Open ChatGPT' }),
        el('a', { href: 'https://copilot.microsoft.com/', target: '_blank', rel: 'noreferrer', text: 'Open Copilot' }))], actions: [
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
    const source = sourcePage();
    if (source) {
      host.replaceChildren(sourceWiki(source, openReview, showBrain, { editSource: noteForm, removeSource }));
      return;
    }
    const deal = active();
    error.textContent = '';
    if (!deal) {
      host.replaceChildren(board(), error);
      return;
    }
    const inner = el('div', { class: 'wiki-in deal-in' },
      el('nav', { class: 'deal-trail', 'aria-label': 'Breadcrumb' },
        el('button', { type: 'button', class: 'trail-link', text: '← Pipeline', onclick: () => openReview() }),
        el('button', { type: 'button', class: 'trail-link graph-link', text: 'Show in Brain', onclick: () => showBrain(dealPath(deal)) })),
      el('header', { class: 'dossier-head' },
        el('h1', { tabindex: '-1', text: deal.name }), stagePicker(deal)));
    const prep = el('section', { class: 'review-section' }, el('h2', { text: 'Next call' }));
    const notes = deal.notes;

    if (notes.length || Object.values(deal.points || {}).some(points => Object.keys(points).length)) prep.append(el('ul', { class: 'deal-questions' }, ...callQuestions(notes, currentStage(deal)).map(q => el('li', { text: q }))),
      button('Export call brief', () => preview(deal)));
    else prep.append(el('p', { class: 'muted', text: 'Add a source to prepare your brief.' }));
    const evidence = el('section', { class: 'review-section' }, el('header', { class: 'evidence-heading' },
      el('h2', { text: 'Sources (' + notes.length + ')' }), button('Add source', () => noteForm(deal))));
    if (notes.length) evidence.append(sourceList(deal, openPage));

    inner.append(evidence, allFields(deal), prep);
    inner.append(
      el('button', { type: 'button', class: 'quiet', text: 'Remove deal', onclick: () =>
        confirmRemoval('Remove ' + deal.name + ' and all its notes?', () => removeDeal(deal.id)) }));

    const stageFocused = host.contains(document.activeElement) && document.activeElement.matches('select[aria-label="Stage"]');
    host.replaceChildren(inner); inner.append(error);
    if (stageFocused) inner.querySelector('select[aria-label="Stage"]').focus({ preventScroll: true });
  }

  function removeSource(deal, note) {
    confirmRemoval('Remove “' + note.title + '” from ' + deal.name + '?', () => removeNote(deal.id, note.id));
  }

  return { render, pick, openReview, editSource: noteForm, removeSource, currentDeal: active, stageId: () => viewingStage,
    setDeals(records) { deals = records; } };
}
