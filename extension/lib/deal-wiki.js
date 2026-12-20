import { dotMap } from './dot-links.js';
import { slug, sourceURL, trust, topicPages, titleOf } from './brain.js';
import { stages } from './deals.js';
import { el } from './ui.js';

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

    for (const note of deal.notes) {
      const key = sourcePath(deal.id, note.id);
      const ref = 'S' + note.number;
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
  const { edges, parents, branches } = dotMap(brain, index);
  graph.set([...Object.keys(brain.files), ...index.pages.keys()], edges, { highlight, parents, branches, pages: index.pages, topics: topicPages(brain), noteTitle: path => titleOf(brain, path) });
  graph.status(path => index.pages.has(path) ? '' : trust(brain.files[path]));
}

export function graphSummary(brain, index) {
  const { paths, edges } = dotMap(brain, index);
  if (!paths.size) return 'Empty Brain';
  const connections = edges.filter(([a,b]) => paths.has(a) && paths.has(b)).length;
  const items = [[paths.size, 'dot'], [connections, 'connection'], [index.deals, 'deal']];

  return items.flatMap(([n, word]) => n ? [n + ' ' + word + (n === 1 ? '' : 's')] : []).join(' · ');
}

const action = (label, run, cls = 'ghost') => el('button', { type: 'button', class: cls, text: label, onclick: run });

function sourceMeta(note) {
  const url = sourceURL(note.url);

  return [url ? new URL(url).hostname : 'Saved note', note.date].filter(Boolean).join(' · ');
}

export function sourceList(deal, openWiki) {
  const list = el('ul', { class: 'evidence-list' });

  for (const note of deal.notes) {
    const url = sourceURL(note.url);
    list.append(el('li', { class: 'source-item' }, el('button', { type: 'button', class: 'evidence-row', onclick: () => openWiki(sourcePath(deal.id, note.id)) },
      el('span', { class: 'source-id', text: 'S' + note.number }),
      el('span', { class: 'evidence-title' }, el('strong', { text: note.title }), el('small', { text: sourceMeta(note) })),
      el('span', { 'aria-hidden': 'true', text: '›' })),
      url ? el('a', { class: 'source-original', href: url, target: '_blank', rel: 'noreferrer',
        'aria-label': 'Open original source for ' + note.title, text: 'Original ↗' }) : null));
  }
  return list;
}

export function sourceWiki(page, openReview, showBrain, { editSource, removeSource }) {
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
    el('nav', { class: 'deal-trail', 'aria-label': 'Breadcrumb' },
      action('Deals', () => openReview(), 'trail-link'), el('span', { 'aria-hidden': 'true', text: '/' }),
      action(deal.name, () => openReview(deal.id), 'trail-link'), el('span', { 'aria-hidden': 'true', text: '/' }),
      el('span', { 'aria-current': 'page', text: page.ref }), action('Show in Brain', () => showBrain(page.path), 'trail-link graph-link')),
    el('header', { class: 'dossier-head' }, el('div', {},
      el('h1', { text: note.title }), el('p', { class: 'muted', text: sourceMeta(note) })), action('Edit source', () => editSource(deal, note))),
    el('section', { class: 'wiki-section' }, el('h2', { text: 'Saved evidence' }),
      el('p', { class: 'evidence-text', text: note.text }),
      url ? el('a', { href: url, target: '_blank', rel: 'noreferrer', class: 'original-source', text: 'Open original source ↗' }) : null),
    citations.length ? el('section', { class: 'wiki-section' }, el('h2', { text: 'Cited in stage data' }), el('dl', { class: 'fact-table' }, ...citations)) : null,
    note.question ? el('section', { class: 'wiki-section' }, el('h2', { text: 'Next-call question' }), el('p', { text: note.question })) : null,
    action('Remove source', () => removeSource(deal, note), 'quiet'));
}
