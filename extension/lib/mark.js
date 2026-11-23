// The KOBO brain mark. Eyes carry the class "eye" so they can blink.
const SIDE_L = 'M 193.0 54.0 C 175.9 31.5, 115.7 41.6, 117.8 66.6 C 91.3 58.6, 54.1 101.8, 71.3 120.6 C 45.7 127.3, 45.7 180.7, 71.3 187.4 C 54.1 206.2, 91.3 249.4, 117.8 241.4 C 115.7 266.4, 175.9 276.5, 193.0 254.0';
const SIDE_R = 'M 207.0 54.0 C 224.1 31.5, 284.3 41.6, 282.2 66.6 C 308.7 58.6, 345.9 101.8, 328.7 120.6 C 354.3 127.3, 354.3 180.7, 328.7 187.4 C 345.9 206.2, 308.7 249.4, 282.2 241.4 C 284.3 266.4, 224.1 276.5, 207.0 254.0';
const NS = 'http://www.w3.org/2000/svg';

export function svg(tag, attrs = {}, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (parent) parent.appendChild(node);
  return node;
}

/** Brain mark as an <svg>. `stroke` is the stroke width in mark units (the mark is 320 wide). */
export function mark({ stroke = 16, className = '' } = {}) {
  const root = svg('svg', { viewBox: '40 16 320 290', class: 'mark ' + className, 'aria-hidden': 'true' });
  const g = svg('g', { fill: 'none', stroke: '#00a854', 'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, root);
  svg('path', { d: SIDE_L }, g);
  svg('path', { d: SIDE_R }, g);
  svg('line', { x1: 200, y1: 58, x2: 200, y2: 250 }, g);
  svg('line', { x1: 150, y1: 128, x2: 150, y2: 166, class: 'eye' }, g);
  svg('line', { x1: 250, y1: 128, x2: 250, y2: 166, class: 'eye' }, g);
  return root;
}

/** Wordmark: K + brain + BO. */
export function wordmark(className = '') {
  const el = document.createElement('span');
  el.className = 'wordmark ' + className;
  el.setAttribute('aria-label', 'KOBO');
  el.append('K', mark({ stroke: 24 }), 'BO');
  return el;
}
