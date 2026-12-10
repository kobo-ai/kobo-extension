// Living graph of the brain: files are dots, wikilinks are lines, the KOBO brain is the hub.
import { svg, mark } from './mark.js';
import { display } from './brain.js';

const GREEN = '#00764a', GREY = '#6b7a6c';

export class Graph {
  /** @param host element to draw into. options: { labels, onOpen(path) } */
  constructor(host, { labels = true, onOpen = () => {} } = {}) {
    this.host = host; this.labels = labels; this.onOpen = onOpen;
    this.nodes = new Map(); this.edges = []; this.drag = null; this.running = false; this.tick = 0;
    this.still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.root = svg('svg', { class: 'graph', role: 'group', 'aria-label': 'Brain graph of pages, deals and sources' }, host);
    this.gLinks = svg('g', { class: 'g-links' }, this.root);
    this.spokes = svg('path', { class: 'spoke', fill: 'none' }, this.gLinks);
    this.links = svg('path', { class: 'link', fill: 'none' }, this.gLinks);
    this.selectedLinks = svg('path', { class: 'selected-links', fill: 'none' }, this.gLinks);
    this.gNodes = svg('g', { class: 'g-nodes' }, this.root);
    this.hub = svg('g', { class: 'hub' }, this.root);
    svg('circle', { r: 56, class: 'hub-halo' }, this.hub);
    svg('circle', { r: 46, class: 'hub-disc' }, this.hub);
    const logo = mark({ stroke: 16, className: 'hub-mark' });
    logo.setAttribute('x', -34); logo.setAttribute('y', -31); logo.setAttribute('width', 68); logo.setAttribute('height', 62);
    this.hub.appendChild(logo);
    const title = svg('title', {}, this.hub); title.textContent = 'README.md, the index of this brain';
    this.hub.addEventListener('click', () => this.onOpen('README.md'));
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    this.root.addEventListener('pointermove', (e) => this.move(e));
    this.root.addEventListener('pointerup', () => this.release());
    this.root.addEventListener('pointerleave', () => this.release());
  }

  resize() {
    const box = this.host.getBoundingClientRect();
    const oldW = this.w, oldH = this.h;
    this.w = Math.max(240, box.width); this.h = Math.max(140, box.height);
    // Keep the layout when the area changes size instead of piling dots against one edge.
    if (oldW && oldH && (oldW !== this.w || oldH !== this.h)) for (const n of this.nodes.values()) { n.x = (n.x / oldW) * this.w; n.y = (n.y / oldH) * this.h; }
    this.root.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`);
    this.scale = Math.min(1.25, Math.max(0.55, Math.min(this.w / 760, this.h / 560)));
    this.hub.setAttribute('transform', `translate(${this.w / 2} ${this.h / 2}) scale(${this.scale})`);
    this.start();
  }

  /** Replace the data. Paths that were not there before grow in. */
  set(paths, edges, { highlight = null, pages, topics = [] } = {}) {
    const keep = new Set(paths.filter((p) => p !== 'README.md'));
    for (const [path, node] of this.nodes) if (!keep.has(path)) { node.el.remove(); this.nodes.delete(path); }
    const fresh = this.nodes.size > 0;
    let i = 0;
    for (const path of keep) {
      i++;
      if (this.nodes.has(path)) continue;
      const angle = (i / Math.max(1, keep.size)) * Math.PI * 2 + (fresh ? Math.random() : 0);
      const radius = (fresh ? 60 : 170 + (i % 3) * 40) * this.scale;
      const el = svg('g', { class: 'node' + (fresh ? ' is-new' : ''), tabindex: 0, role: 'button', 'aria-label': 'Open ' + path }, this.gNodes);
      svg('circle', { r: 16, fill: 'transparent', 'pointer-events': 'all' }, el);
      svg('circle', { class: 'pulse', r: 16 }, el);
      svg('circle', { class: 'dot', r: path.includes('/') ? 7 : 6, fill: path.includes('/') ? GREEN : GREY }, el);
      const label = svg('text', { class: 'label', y: 22, 'text-anchor': 'middle' }, el); label.textContent = display(path);
      const tip = svg('title', {}, el); tip.textContent = path;
      const node = { path, el, x: this.w / 2 + Math.cos(angle) * radius, y: this.h / 2 + Math.sin(angle) * radius, vx: 0, vy: 0, phase: Math.random() * 6.28 };
      const parent = this.nodes.get(pages?.get(path)?.parent);
      if (parent) {
        node.x = parent.x + Math.cos(angle) * 55 * this.scale;
        node.y = parent.y + Math.sin(angle) * 55 * this.scale;
      }
      el.addEventListener('pointerdown', (e) => { if (this.picking) return; this.drag = { node, moved: false }; el.setPointerCapture?.(e.pointerId); e.preventDefault(); });
      el.addEventListener('click', () => { if (!this.dragged) this.onOpen(path); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onOpen(path); } });
      this.nodes.set(path, node);
      if (fresh) setTimeout(() => el.classList.remove('is-new'), 2400);
    }
    for (const [path, page] of pages || []) {
      const node = this.nodes.get(path);
      const full = page.note ? page.note.title + ' · Source ' + page.ref + ' for ' + page.deal.name : page.deal.name + ' · Deal';
      if (node.caption === full) continue;
      node.caption = full;
      node.el.dataset.kind = page.kind;
      node.el.querySelector('title').textContent = full;
      node.el.setAttribute('aria-label', 'Open ' + full);
      const label = page.label.length > 32 ? page.label.slice(0, 31) + '…' : page.label;
      node.el.querySelector('.label').textContent = label;
    }
    for (const { path, name } of topics) {
      const node = this.nodes.get(path);
      node.caption = 'Topic ' + name;
      node.el.dataset.kind = 'topic';
      node.el.querySelector('.label').textContent = name.length > 32 ? name.slice(0, 31) + '…' : name;
      node.el.querySelector('title').textContent = node.caption;
      node.el.setAttribute('aria-label', 'Open ' + node.caption);
    }
    this.root.classList.toggle('with-labels', this.labels);
    this.edges = edges.filter(([a, b]) => (this.nodes.has(a) || a === 'README.md') && (this.nodes.has(b) || b === 'README.md'));
    this.select(highlight);
    this.heat = 1; this.start();
  }

  /** Stop or resume all motion (drift and blinking). Dots can still be dragged. */
  pause(on) { this.paused = !!on; if (this.paused) this.heat = 0; this.root.classList.toggle('is-paused', this.paused); if (!this.paused) this.start(); }
  /** One blink of the hub's eyes, as confirmation that something was saved. */
  blink() { this.hub.classList.remove('blink-now'); void this.hub.getBoundingClientRect(); this.hub.classList.add('blink-now'); setTimeout(() => this.hub.classList.remove('blink-now'), 700); }
  /** Show each file's trust status: status(path) returns 'scanned' | 'cleaned' | 'unscanned'. */
  status(of) { for (const [p, node] of this.nodes) { const s = of(p); node.el.classList.toggle('had-hidden', s === 'cleaned'); node.el.classList.toggle('is-unscanned', s === 'unscanned'); } }

  select(path) {
    this.highlightedPage = this.nodes.get(path)?.el.dataset.kind ? path : null;
    const neighbors = new Set();
    if (this.highlightedPage) {
      for (const [a, b] of this.edges) {
        if (a === path) neighbors.add(b);
        if (b === path) neighbors.add(a);
      }
    }
    for (const [p, node] of this.nodes) {
      node.el.classList.toggle('is-selected', p === path);
      node.el.classList.toggle('is-related', neighbors.has(p));
    }
    this.start();
  }

  topicSelection(selected, connected = new Set()) {
    this.picking = Boolean(selected);
    this.start();
    for (const [path, { el, caption }] of this.nodes) {
      if (!selected) {
        el.removeAttribute('aria-pressed');
        el.removeAttribute('aria-disabled');
        el.setAttribute('aria-label', 'Open ' + (caption || path));
        continue;
      }
      const disabled = Boolean(el.dataset.kind) || connected.has(path);
      el.setAttribute('aria-disabled', String(disabled));
      el.setAttribute('aria-pressed', String(selected.has(path) || connected.has(path)));
      el.setAttribute('aria-label', (connected.has(path) ? 'Already linked ' : disabled ? '' : 'Select ') + (caption || path));
    }
  }

  point(name) { return name === 'README.md' ? { x: this.w / 2, y: this.h / 2 } : this.nodes.get(name); }

  move(e) {
    if (!this.drag) return;
    const box = this.root.getBoundingClientRect();
    const node = this.drag.node; this.drag.moved = true;
    node.x = (e.clientX - box.left) * (this.w / box.width); node.y = (e.clientY - box.top) * (this.h / box.height); node.vx = node.vy = 0;
    this.heat = Math.max(this.heat, 0.5); this.start();
  }
  release() { this.dragged = !!(this.drag && this.drag.moved); this.drag = null; setTimeout(() => { this.dragged = false; }, 0); }

  start() { if (!this.running) { this.running = true; requestAnimationFrame(() => this.step()); } }

  step() {
    const nodes = [...this.nodes.values()]; const cx = this.w / 2, cy = this.h / 2, s = this.scale;
    this.tick += 1; this.heat = Math.max(this.still || this.paused ? 0 : 0.06, (this.heat || 0) * 0.985);
    for (const n of nodes) {
      if (this.drag && this.drag.node === n) continue;
      let fx = 0, fy = 0;
      // keep a ring around the hub
      const dx = n.x - cx, dy = n.y - cy, d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(this.w, this.h) / 2 - 26;
      const rest = Math.min((n.path.includes('/') ? 210 : 150) * s, n.path.includes('/') ? reach : reach * 0.68);
      fx += (dx / d) * (rest - d) * 0.012; fy += (dy / d) * (rest - d) * 0.012;
      for (const m of nodes) {
        if (m === n) continue;
        const ex = n.x - m.x, ey = n.y - m.y, e2 = ex * ex + ey * ey + 40;
        const push = (5200 * s * s) / e2; const len = Math.sqrt(e2);
        fx += (ex / len) * push * 0.05; fy += (ey / len) * push * 0.05;
      }
      n.fx = fx; n.fy = fy;
    }
    for (const [a, b] of this.edges) {
      const p = this.nodes.get(a), q = this.nodes.get(b);
      if (!p || !q) continue;
      const ex = q.x - p.x, ey = q.y - p.y, len = Math.hypot(ex, ey) || 1, pull = (len - 130 * s) * 0.004;
      p.fx += (ex / len) * pull; p.fy += (ey / len) * pull; q.fx -= (ex / len) * pull; q.fy -= (ey / len) * pull;
    }
    for (const n of nodes) {
      if (!this.picking && !(this.drag && this.drag.node === n)) {
        const drift = this.still || this.paused ? 0 : 0.016;
        n.vx = (n.vx + n.fx) * 0.86 + Math.cos(this.tick * 0.006 + n.phase) * drift;
        n.vy = (n.vy + n.fy) * 0.86 + Math.sin(this.tick * 0.007 + n.phase * 1.7) * drift;
        n.x += n.vx; n.y += n.vy;
      }
      n.x = Math.min(this.w - 24, Math.max(24, n.x)); n.y = Math.min(this.h - 30, Math.max(20, n.y));
      n.el.setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`);
    }
    const spokes = [], links = [], selected = [];
    for (const [a, b] of this.edges) {
      const p = this.point(a), q = this.point(b);
      const group = a === 'README.md' || b === 'README.md' ? spokes : links;
      const segment = `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
      group.push(segment);
      if (a === this.highlightedPage || b === this.highlightedPage) selected.push(segment);
    }
    this.selectedLinks.setAttribute('d', selected.join(''));
    this.spokes.setAttribute('d', spokes.join(''));
    this.links.setAttribute('d', links.join(''));
    if (this.picking || ((this.still || this.paused) && this.heat <= 0.02 && !this.drag)) { this.running = false; return; }
    if (document.hidden) { this.running = false; document.addEventListener('visibilitychange', () => this.start(), { once: true }); return; }
    // Leave time for input and painting when hundreds of SVG elements move together.
    if (nodes.length > 60 && !this.drag) setTimeout(() => requestAnimationFrame(() => this.step()), 40);
    else requestAnimationFrame(() => this.step());
  }
}
