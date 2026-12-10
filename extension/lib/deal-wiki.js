import { slug, sourceURL, links, trust, stats, topicPages, titleOf } from './brain.js';
import { currentStage, stages } from './deals.js';
import { el, summary } from './ui.js';

export function dealPath(deal) {
  return '@deals/' + deal.id + '/' + slug(deal.name) + '.md';
}

export function sourcePath(dealId, noteId) {
  return '@deals/' + dealId + '/sources/' + noteId + '.md';
}

export function dealIndex(deals) {
  const pages = new Map();
  const edges = [];
  let sources = 0;

  for (const deal of deals) {
    const path = dealPath(deal);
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
  graph.set([...Object.keys(brain.files), ...index.pages.keys()], [...links(brain), ...index.edges], { highlight, pages: index.pages, topics: topicPages(brain), noteTitle: path => titleOf(brain, path) });
  graph.status(path => index.pages.has(path) ? '' : trust(brain.files[path]));
}

export function graphSummary(brain, index) {
  const counts = stats(brain);

  if (!index.deals) return summary(counts);
  const items = [[counts.files, 'file'], [index.deals, 'deal'], [index.sources, 'source'], [counts.links + index.edges.length, 'link']];

  return items.flatMap(([n, word]) => n ? [n + ' ' + word + (n === 1 ? '' : 's')] : []).join(' · ');
}

const action = (label, run, cls = 'ghost') => el('button', { type: 'button', class: cls, text: label, onclick: run });

export function dealTrail(deal, current, openWiki, showBrain, path = dealPath(deal)) {
  const nav = el('nav', { class: 'deal-trail', 'aria-label': 'Breadcrumb' });
  const separator = () => el('span', { 'aria-hidden': 'true', text: '/' });
  nav.append(action('Brain', () => showBrain(path), 'trail-link'), separator());
  if (current) nav.append(action(deal.name, () => openWiki(dealPath(deal)), 'trail-link'), separator());
  nav.append(el('span', { 'aria-current': 'page', text: current || deal.name }));
  return nav;
}

function sourceMeta(note) {
  const url = sourceURL(note.url);

  return [url ? new URL(url).hostname : 'Saved note', note.date].filter(Boolean).join(' · ');
}

export function sourceList(deal, openWiki) {
  const list = el('ul', { class: 'evidence-list' });

  for (const [i, note] of deal.notes.entries()) {
    const url = sourceURL(note.url);
    list.append(el('li', { class: 'source-item' }, el('button', { type: 'button', class: 'evidence-row', onclick: () => openWiki(sourcePath(deal.id, note.id)) },
      el('span', { class: 'source-id', text: 'S' + (i + 1) }),
      el('span', { class: 'evidence-title' }, el('strong', { text: note.title }), el('small', { text: sourceMeta(note) })),
      el('span', { 'aria-hidden': 'true', text: '›' })),
      url ? el('a', { class: 'source-original', href: url, target: '_blank', rel: 'noreferrer',
        'aria-label': 'Open original source for ' + note.title, text: 'Original ↗' }) : null));
  }
  return list;
}

export function dealWiki(page, openWiki, review, { editFields, addSource }, showBrain) {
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
      const value = el('dd', { class: point ? '' : 'muted' }, point?.value || '—');

      if (source) value.append(' ', action(source.ref, () => openWiki(source.path), 'cite'));
      rows.append(el('div', {}, el('dt', { text: name }), value));
    }

    fields.append(rows);
  }

  return el('article', { class: 'wiki-in deal-dossier' },
    dealTrail(deal, null, openWiki, showBrain),
    el('header', { class: 'dossier-head' }, el('div', {},
      el('h1', { text: deal.name }), el('p', { class: 'stage-status' }, 'Current stage ', el('strong', { text: current.name }))),
      action('Open deal review', () => review(deal.id), 'btn primary')),
    el('section', { class: 'wiki-section' }, el('header', { class: 'evidence-heading' },
      el('h2', {}, 'Sources ', el('span', { class: 'count', text: String(sources.length) })), action('Add source', () => addSource(deal))),
      sources.length ? sourceList(deal, openWiki) : el('p', { class: 'muted', text: 'No sources yet.' })), fields);
}

export function sourceWiki(page, openWiki, showBrain, { editSource, removeSource }) {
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
    dealTrail(deal, page.ref, openWiki, showBrain, page.path),
    el('header', { class: 'dossier-head' }, el('div', {},
      el('h1', { text: note.title }), el('p', { class: 'muted', text: sourceMeta(note) })), action('Edit source', () => editSource(deal, note))),
    el('section', { class: 'wiki-section' }, el('h2', { text: 'Saved evidence' }),
      el('p', { class: 'evidence-text', text: note.text }),
      url ? el('a', { href: url, target: '_blank', rel: 'noreferrer', class: 'original-source', text: 'Open original source ↗' }) : null),
    citations.length ? el('section', { class: 'wiki-section' }, el('h2', { text: 'Cited in stage data' }), el('dl', { class: 'fact-table' }, ...citations)) : null,
    note.question ? el('section', { class: 'wiki-section' }, el('h2', { text: 'Next-call question' }), el('p', { text: note.question })) : null,
    action('Remove source', () => removeSource(deal, note), 'quiet'));
}
