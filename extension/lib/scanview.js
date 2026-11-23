// The visible scan. The checks themselves finish in milliseconds; this plays their real results back
// one line at a time so the user sees what was checked. A click skips to the result. No timing is claimed.
import { el } from './ui.js';

const STEP = 720; // ms per check line: 4 lines ≈ 3 seconds
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('motion-paused');

function row(check) {
  const mark = el('span', { class: 'chk-mark', text: '·' });
  const result = el('span', { class: 'chk-result', text: 'checking…' });
  const node = el('li', { class: 'chk is-pending' }, mark, el('span', { class: 'chk-label' }, el('b', { text: check.label }), el('small', { text: check.hint })), result);
  const reveal = () => {
    node.classList.remove('is-pending'); node.classList.add('is-' + check.state);
    mark.textContent = check.state === 'ok' ? '✓' : check.state === 'found' ? '!' : '–';
    result.textContent = check.state === 'ok' ? 'none found' : check.state === 'found' ? `${check.count} found` : 'not applicable, no formatting';
  };
  return { node, reveal };
}

/**
 * Show the scan in `host`. checks: from inspect() or summarize(). Resolves when all lines are shown.
 * options: { title, subject, instant }
 */
export function playScan(host, checks, { title = 'Scanning before saving', subject = '', instant = false } = {}) {
  const rows = checks.map(row);
  const head = el('p', { class: 'eyebrow', text: title });
  const status = el('p', { class: 'scan-status', role: 'status' });
  const card = el('div', { class: 'scan-card', title: 'Click to skip' }, head, subject ? el('p', { class: 'muted', text: subject }) : null, el('ul', { class: 'chk-list' }, ...rows.map((r) => r.node)), status);
  host.replaceChildren(card);
  const total = checks.reduce((n, c) => n + c.count, 0);
  return new Promise((resolve) => {
    let i = 0, timer = null, done = false;
    const finish = () => {
      if (done) return; done = true; clearTimeout(timer);
      for (; i < rows.length; i++) rows[i].reveal();
      document.body.classList.remove('scanning'); document.body.classList.toggle('scan-found', total > 0);
      card.removeAttribute('title'); card.classList.add('is-done');
      head.textContent = total ? 'Scan finished · hidden text found' : 'Scan finished';
      status.textContent = total ? `${total} hidden item${total === 1 ? '' : 's'} found. Nothing is stored until you decide.` : 'No hidden text found.';
      status.classList.toggle('is-found', total > 0);
      resolve(total);
    };
    if (instant || calm()) { finish(); return; }
    document.body.classList.remove('scan-found'); document.body.classList.add('scanning');
    card.addEventListener('click', finish, { once: true });
    const next = () => { if (done) return; rows[i].reveal(); i++; if (i >= rows.length) timer = setTimeout(finish, STEP * 0.6); else timer = setTimeout(next, STEP); };
    timer = setTimeout(next, STEP * 0.7);
  });
}

/** Clear the "found" look of the brain once the user has decided. */
export function settle() { document.body.classList.remove('scanning', 'scan-found'); }

/** List findings as text. Everything is rendered with textContent. */
export function findingList(findings, max = 8) {
  const list = el('div', { class: 'find-list' });
  for (const f of findings.slice(0, max)) list.append(el('div', { class: 'find' }, el('i', { text: f.label }), el('span', { text: f.text })));
  if (findings.length > max) list.append(el('p', { class: 'muted', text: `and ${findings.length - max} more` }));
  return list;
}

/** A compact, static receipt of a finished scan (for the saved card and the log). */
export function receipt(checks) {
  const list = el('ul', { class: 'chk-list is-compact' });
  for (const c of checks) { const r = row(c); r.reveal(); list.append(r.node); }
  return list;
}
