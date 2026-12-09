import { slug, sourceURL, links, trust, stats } from './brain.js';
import { currentStage, stages } from './deals.js';
import { el, summary } from './ui.js';

export function sourcePath(dealId, noteId) {
  return '@deals/' + dealId + '/sources/' + noteId + '.md';
}

export function dealIndex(deals) {
  const pages = new Map();
  const edges = [];
  let sources = 0;

  for (const deal of deals) {
    const path = '@deals/' + deal.id + '/' + slug(deal.name) + '.md';
    const page = { path, deal, kind: 'deal', label: deal.name, sources: [] };
    pages.set(path, page);
    edges.push(['README.md', path]);

    for (const [index, note] of deal.notes.entries()) {
      const key = sourcePath(deal.id, note.id);
      const ref = 'S' + (index + 1);
      const source = { path: key, parent: path, deal, note, ref, kind: 'source', label: ref + ' · ' + note.title };
      page.sources.push(source);
      pages.set(key, source);
      edges.push([path, key]);
      sources++;
    }
  }

  return { pages, edges, sources, deals: deals.length };
}

export function drawBrainGraph(graph, brain, index, highlight) {
  graph.set([...Object.keys(brain.files), ...index.pages.keys()], [...links(brain), ...index.edges], { highlight, pages: index.pages });
  graph.status(path => index.pages.has(path) ? '' : trust(brain.files[path]));
}

export function graphSummary(brain, index) {
  const counts = stats(brain);

  if (!index.deals) return summary(counts);
  const items = [[counts.files, 'file'], [index.deals, 'deal'], [index.sources, 'source'], [counts.links + index.edges.length, 'link']];

  return items.flatMap(([n, word]) => n ? [n + ' ' + word + (n === 1 ? '' : 's')] : []).join(' · ');
}

const action = (label, run, cls = 'ghost') => el('button', { type: 'button', class: cls, text: label, onclick: run });

function sourceMeta(note) {
  const url = sourceURL(note.url);

  return [url ? new URL(url).hostname : 'Saved note', note.date].filter(Boolean).join(' · ');
}

export function dealWiki(page, openWiki, review, { editFields, addSource }) {
  const { deal, sources } = page;
  const current = currentStage(deal);
  const fields = el('section', { class: 'wiki-section' }, el('header', { class: 'evidence-heading' },
    el('h2', { text: 'Stage data' }), action('Edit fields', () => editFields(deal))));

  for (const stage of [current, ...stages.filter(s => s !== current)]) {
    const points = deal.points?.[stage.id] || {};

    if (stage !== current && !Object.keys(points).length) continue;
    const rows = el('dl', { class: 'fact-table' });

    if (stage !== current) fields.append(el('h3', { text: stage.name }));

    for (const name of stage.fields) {
      const point = points[name];

      if (!point && stage !== current) continue;
      const source = point?.source && sources.find(item => item.note.id === point.source);
      const value = el('dd', { class: point ? '' : 'muted' }, point?.value || 'Not recorded');

      if (source) value.append(' ', action(source.ref, () => openWiki(source.path), 'cite'));
      rows.append(el('div', {}, el('dt', { text: name }), value));
    }

    fields.append(rows);
  }

  const list = el('ul', { class: 'evidence-list' });

  for (const source of sources) {
    list.append(el('li', {}, el('button', { type: 'button', class: 'evidence-row', onclick: () => openWiki(source.path) },
      el('span', { class: 'source-id', text: source.ref }),
      el('span', { class: 'evidence-title' }, el('strong', { text: source.note.title }), el('small', { text: sourceMeta(source.note) })),
      el('span', { 'aria-hidden': 'true', text: '›' }))));
  }

  return el('article', { class: 'wiki-in deal-dossier' },
    el('header', { class: 'dossier-head' }, el('div', {}, el('p', { class: 'eyebrow', text: 'Deal overview' }),
      el('h1', { text: deal.name }), el('p', { class: 'stage-status' }, 'Current stage ', el('strong', { text: current.name }))),
      action('Open deal review', () => review(deal.id), 'btn primary')),
    el('section', { class: 'wiki-section' }, el('header', { class: 'evidence-heading' },
      el('h2', {}, 'Sources ', el('span', { class: 'count', text: String(sources.length) })), action('Add source', () => addSource(deal))),
      sources.length ? list : el('p', { class: 'muted', text: 'Save a call note, web passage or deck excerpt here.' })), fields);
}

export function sourceWiki(page, openWiki) {
  const { deal, note } = page;
  const url = sourceURL(note.url);
  const citations = [];

  for (const stage of stages) {
    for (const name of stage.fields) {
      const point = deal.points?.[stage.id]?.[name];

      if (point?.source === note.id) citations.push(el('div', {}, el('dt', { text: stage.name + ' · ' + name }), el('dd', { text: point.value })));
    }
  }

  return el('article', { class: 'wiki-in deal-dossier' },
    el('div', {}, action('‹ ' + deal.name, () => openWiki(page.parent), 'back-to-deal')),
    el('header', { class: 'dossier-head' }, el('div', {}, el('p', { class: 'eyebrow', text: 'Deal source · ' + page.ref }),
      el('h1', { text: note.title }), el('p', { class: 'muted', text: sourceMeta(note) }))),
    el('section', { class: 'wiki-section' }, el('h2', { text: 'Saved evidence' }),
      el('p', { class: 'evidence-text', text: note.text }),
      url ? el('a', { href: url, target: '_blank', rel: 'noreferrer', class: 'original-source', text: 'Open original source ↗' }) : null),
    citations.length ? el('section', { class: 'wiki-section' }, el('h2', { text: 'Cited in stage data' }), el('dl', { class: 'fact-table' }, ...citations)) : null,
    note.question ? el('section', { class: 'wiki-section' }, el('h2', { text: 'Next-call question' }), el('p', { text: note.question })) : null);
}
