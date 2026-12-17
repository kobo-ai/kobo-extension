// Living graph of the brain: files are dots, wikilinks are lines, the KOBO brain is the hub.
import { svg, mark } from './mark.js';
import { topicGroups, topicLayout } from './topic-layout.js';
import { branchDrag } from './graph-drag.js';
import { lockedLayout } from './locked-layout.js';
import { display } from './brain.js';

const GREEN = '#00764a', GREY = '#6b7a6c';

export class Graph {
  /** @param host element to draw into. options: { labels, onOpen(path), onMove(child, parent, previous) } */
  constructor(host, { labels = true, onOpen = () => {}, onMove } = {}) {
    this.host = host; this.labels = labels; this.onOpen = onOpen; this.onMove = onMove;
    this.parents = new Map();
    this.groups = [];
    this.members = new Set();
    this.topicBounds = [];
    this.measure = document.createElement('canvas').getContext('2d');
    this.nodes = new Map(); this.edges = []; this.drag = null; this.running = false; this.tick = 0;
    this.still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.root = svg('svg', { class: 'graph', role: 'group', 'aria-label': 'Brain graph of pages, deals and sources' }, host);
    this.gLinks = svg('g', { class: 'g-links' }, this.root);
    this.spokes = svg('path', { class: 'spoke', fill: 'none' }, this.gLinks);
    this.links = svg('path', { class: 'link', fill: 'none' }, this.gLinks);
    this.selectedLinks = svg('path', { class: 'selected-links', fill: 'none' }, this.gLinks);
    this.crossLinks = svg('path', { class: 'topic-crosslinks', fill: 'none' }, this.gLinks);
    this.gNodes = svg('g', { class: 'g-nodes' }, this.root);
    const inspect = (event, leaving) => {
      const element = leaving ? event.relatedTarget : event.target;
      const member = element?.closest?.('.node')?.dataset.member;
      const key = event.type.startsWith('focus') ? 'focusedMember' : 'hoveredMember';
      if (this[key] !== member) { this[key] = member; this.start(); }
    };
    for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) {
      this.gNodes.addEventListener(type, event => inspect(event, type.endsWith('out')));
    }
    this.hub = svg('g', { class: 'hub' }, this.root);
    svg('circle', { r: 56, class: 'hub-halo' }, this.hub);
    svg('circle', { r: 46, class: 'hub-disc' }, this.hub);
    const logo = mark({ stroke: 16, className: 'hub-mark' });
    logo.setAttribute('x', -34); logo.setAttribute('y', -31); logo.setAttribute('width', 68); logo.setAttribute('height', 62);
    this.hub.appendChild(logo);
    const title = svg('title', {}, this.hub); title.textContent = 'Brain overview';
    this.hub.setAttribute('role', 'button');
    this.hub.setAttribute('tabindex', '0');
    this.hub.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.onOpen('README.md'); }
    });
    this.hub.addEventListener('click', () => this.onOpen('README.md'));
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    this.root.addEventListener('pointermove', (e) => this.move(e));
    this.root.classList.toggle('can-move', Boolean(onMove));
    this.root.addEventListener('pointerup', e => this.release(e));
    for (const event of ['pointercancel', 'lostpointercapture']) {
      this.root.addEventListener(event, e => { if (this.drag?.id === e.pointerId) this.release(); });
    }
    this.cancelDrag = e => { if (e.type === 'blur' || e.key === 'Escape') this.release(); };
  }

  setLocked(locked) {
    this.release();
    this.locked = locked;
    this.root.classList.toggle('is-locked', locked);
    this.resize();
  }

  resize() {
    const box = this.host.getBoundingClientRect();
    const oldW = this.w, oldH = this.h, oldCenter = this.center;
    this.center = null;
    this.w = Math.max(240, box.width); this.h = Math.max(140, box.height);
    if (this.locked) {
      // Keep labels readable and let long branches overflow the viewport.
      const fit = Math.min(1, this.w / 480);
      this.w /= fit;
      this.h /= fit;
      this.measure.font = '600 13px Inter, sans-serif';
      const layout = lockedLayout(this.nodes, this.parents, this.w, this.h,
        path => this.measure.measureText(this.nodes.get(path).captionText || this.noteTitle(path)).width);
      this.w = layout.width;
      this.center = layout.center;
      this.h = layout.height;
      this.root.style.height = this.h * fit + 'px';
      this.root.style.width = this.w * fit + 'px';
      if (box.width && this.center !== oldCenter) {
        this.host.scrollLeft = this.center * fit - box.width / 2;
      }
      for (const [path, slot] of layout.slots) {
        const node = this.nodes.get(path);
        node.x = slot.x; node.y = slot.y; node.vx = 0; node.vy = 0;
        const title = node.captionText || this.noteTitle(path);
        let label = title;
        while (label && this.measure.measureText(label).width > slot.labelWidth - 10) label = label.slice(0, -1);
        node.label.textContent = label === title ? title : label.trimEnd() + '…';
        node.tip.textContent = title;
        node.label.setAttribute('x', (slot.outward || 0) * 13);
        node.label.setAttribute('y', slot.outward ? 4 : 23);
        node.label.setAttribute('text-anchor', slot.outward ? (slot.outward < 0 ? 'end' : 'start') : 'middle');
        node.el.classList.toggle('branch', !slot.outward);
        node.el.toggleAttribute('data-leaf', slot.depth > 1);
        node.el.dataset.depth = slot.depth;
      }
    } else {
      this.root.style.removeProperty('width');
      this.root.style.removeProperty('height');
    }
    // Keep the layout when the area changes size instead of piling dots against one edge.
    if (!this.locked && oldW && oldH && (oldW !== this.w || oldH !== this.h)) for (const n of this.nodes.values()) { n.x = (n.x / oldW) * this.w; n.y = (n.y / oldH) * this.h; }
    this.root.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`);
    this.scale = Math.min(1.25, Math.max(0.55, Math.min(this.w / 760, this.h / 560)));
    this.hub.setAttribute('transform', `translate(${this.center ?? this.w / 2} ${this.h / 2}) scale(${this.scale})`);
    if (!this.locked) {
      for (const node of this.nodes.values()) {
        if (!node.el.hasAttribute('data-leaf') && !node.el.classList.contains('branch')) continue;
        node.el.classList.remove('branch');
        node.el.removeAttribute('data-leaf');
        delete node.el.dataset.depth;
        node.label.setAttribute('x', '0');
        node.label.setAttribute('y', '22');
        node.label.setAttribute('text-anchor', 'middle');
        node.label.textContent = node.captionText || this.noteTitle(node.path);
      }
      this.layoutTopics();
    }
    this.start();
  }

  /** Replace the data. Paths that were not there before grow in. */
  set(paths, edges, { highlight = null, pages, topics = [], parents = new Map(), branches = [], noteTitle = display } = {}) {
    this.release();
    this.parents = parents;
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
      const node = { path, el, label, tip, x: this.w / 2 + Math.cos(angle) * radius, y: this.h / 2 + Math.sin(angle) * radius, vx: 0, vy: 0, phase: Math.random() * 6.28 };
      const parent = this.nodes.get(pages?.get(path)?.parent);
      if (parent) {
        node.x = parent.x + Math.cos(angle) * 55 * this.scale;
        node.y = parent.y + Math.sin(angle) * 55 * this.scale;
      }
      el.dataset.path = path;
      el.addEventListener('pointerdown', e => {
        if (this.drag || !e.isPrimary || e.button !== 0) return;
        this.dragged = false;
        if (this.picking || (this.locked && !this.onMove)) return;
        this.drag = { node, id: e.pointerId, x: e.clientX, y: e.clientY };
        el.setPointerCapture(e.pointerId);
        window.addEventListener('keydown', this.cancelDrag);
        window.addEventListener('blur', this.cancelDrag);
        e.preventDefault();
      });
      el.addEventListener('click', e => { if (!this.dragged || !e.detail) this.onOpen(path); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onOpen(path); } });
      this.nodes.set(path, node);
      if (fresh) setTimeout(() => el.classList.remove('is-new'), 2400);
    }
    for (const [path, page] of pages || []) {
      const node = this.nodes.get(path);
      const full = page.note ? page.note.title + ' · Source ' + page.ref + ' for ' + page.deal.name : page.deal.name + ' · Deal';
      if (node.caption === full) continue;
      node.captionText = page.label;
      node.caption = full;
      node.el.dataset.kind = page.kind;
      node.el.querySelector('title').textContent = full;
      node.el.setAttribute('aria-label', 'Open ' + full);
      const label = page.label.length > 32 ? page.label.slice(0, 31) + '…' : page.label;
      node.el.querySelector('.label').textContent = label;
    }
    for (const { path, name } of topics) {
      const node = this.nodes.get(path);
      node.captionText = name;
      node.caption = 'Topic ' + name;
      node.el.dataset.kind = 'topic';
      node.el.querySelector('.label').textContent = name.length > 32 ? name.slice(0, 31) + '…' : name;
      node.el.querySelector('title').textContent = node.caption;
      node.el.setAttribute('aria-label', 'Open ' + node.caption);
    }
    this.root.classList.toggle('with-labels', this.labels);
    this.edges = edges.filter(([a, b]) => (this.nodes.has(a) || a === 'README.md') && (this.nodes.has(b) || b === 'README.md'));
    this.groups = topicGroups(topics, this.edges, pages, new Map(branches));
    this.members = new Set(this.groups.flatMap(group => group.notes));
    this.noteTitle = noteTitle;
    for (const node of this.nodes.values()) {
      if (node.caption || node.slot?.outward) continue;
      const title = noteTitle(node.path);
      node.label.textContent = title.length > 32 ? title.slice(0, 31) + '…' : title;
      node.tip.textContent = title;
    }
    if (this.locked) this.resize(); else this.layoutTopics();
    this.select(highlight);
    this.heat = 1; this.start();
  }

  layoutTopics() {
    const { slots, bounds } = topicLayout(this.groups, this.w, this.h);
    const hadTopics = this.topicBounds.length > 0;
    this.topicBounds = bounds;
    if (!hadTopics && !bounds.length) return;
    this.measure.font = '600 12px Inter, sans-serif';
    for (const node of this.nodes.values()) {
      const slot = slots.get(node.path);
      const wasMember = Boolean(node.slot?.outward);
      node.slot = slot;
      if (slot) {
        node.x = slot.x; node.y = slot.y; node.vx = 0; node.vy = 0;
      }
      if (!slot?.outward) {
        node.labelHalfWidth = this.measure.measureText(wasMember ? display(node.path) : node.label.textContent).width / 2;
        if (!wasMember) continue;
        delete node.el.dataset.member;
        node.el.removeAttribute('aria-description');
      } else {
        node.el.dataset.member = node.path;
      }
      const name = slot?.outward ? this.noteTitle(node.path) : display(node.path);
      node.tip.textContent = slot?.outward ? name : node.path;
      if (slot?.outward) node.el.setAttribute('aria-description', name);
      node.label.setAttribute('x', slot?.outward ? slot.outward * 12 : 0);
      node.label.setAttribute('y', slot?.outward ? 4 : 22);
      node.label.setAttribute('text-anchor', slot?.outward === -1 ? 'end' : slot?.outward ? 'start' : 'middle');
      let caption = name;
      if (slot?.outward && this.measure.measureText(name).width > slot.labelWidth) {
        while (caption && this.measure.measureText(caption + '…').width > slot.labelWidth) caption = caption.slice(0, -1);
        caption = caption ? caption.trimEnd() + '…' : '';
      }
      node.label.textContent = caption;
    }
  }

  /** Stop or resume all motion (drift and blinking). Dots can still be dragged. */
  pause(on) { this.paused = !!on; if (this.paused) this.heat = 0; this.root.classList.toggle('is-paused', this.paused); if (!this.paused) this.start(); }
  /** One blink of the hub's eyes, as confirmation that something was saved. */
  blink() { this.hub.classList.remove('blink-now'); void this.hub.getBoundingClientRect(); this.hub.classList.add('blink-now'); setTimeout(() => this.hub.classList.remove('blink-now'), 700); }
  /** Show each file's trust status: status(path) returns 'scanned' | 'cleaned' | 'unscanned'. */
  status(of) { for (const [p, node] of this.nodes) { const s = of(p); node.el.classList.toggle('had-hidden', s === 'cleaned'); node.el.classList.toggle('is-unscanned', s === 'unscanned'); } }

  select(path) {
    this.highlightedPage = this.nodes.has(path) ? path : null;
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
    if (this.locked && this.host.clientWidth && !this.host.inert) requestAnimationFrame(() => this.reveal());
  }

  reveal() {
    if (!this.locked || !this.host.clientWidth || this.host.inert) return;
    const target = this.nodes.get(this.highlightedPage)?.el || this.hub;
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  topicSelection(selected, connected = new Set()) {
    this.release();
    this.picking = Boolean(selected);
    this.root.classList.toggle('can-move', !!this.onMove && !this.picking);
    this.start();
    for (const [path, { el, caption }] of this.nodes) {
      if (!selected) {
        el.removeAttribute('aria-pressed');
        el.removeAttribute('aria-disabled');
        el.setAttribute('aria-label', 'Open ' + (caption || path));
        continue;
      }
      const disabled = connected.has(path);
      el.setAttribute('aria-disabled', String(disabled));
      el.setAttribute('aria-pressed', String(selected.has(path) || connected.has(path)));
      el.setAttribute('aria-label', (connected.has(path) ? 'Already linked ' : disabled ? '' : 'Select ') + (caption || path));
    }
  }

  point(name) { return name === 'README.md' ? { x: this.center ?? this.w / 2, y: this.h / 2 } : this.nodes.get(name); }

  move(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.moved = true;
    if (!this.onMove) this.position(d.node, e);
    else if (d.preview) d.preview.move(e);
    else d.preview = branchDrag(this, d.node, e);
  }

  position(node, e) {
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(this.root.getScreenCTM().inverse());
    node.x = point.x; node.y = point.y; node.vx = node.vy = 0;
    this.heat = Math.max(this.heat, 0.5); this.start();
  }

  release(e) {
    const d = this.drag;
    if (!d || (e && e.pointerId !== d.id)) return;
    this.drag = null;
    window.removeEventListener('keydown', this.cancelDrag);
    window.removeEventListener('blur', this.cancelDrag);
    if (d.node.el.hasPointerCapture(d.id)) d.node.el.releasePointerCapture(d.id);
    this.dragged = !!d.moved;
    d.preview?.finish(e);
    this.start();
  }

  start() { if (!this.running) { this.running = true; requestAnimationFrame(() => this.step()); } }

  step() {
    const nodes = [...this.nodes.values()]; const cx = this.w / 2, cy = this.h / 2, s = this.scale;
    this.tick += 1; this.heat = Math.max(this.still || this.paused ? 0 : 0.06, (this.heat || 0) * 0.985);
    const spaceLabels = this.groups.length && this.labels && nodes.length <= 60;
    if (!this.locked && !(this.onMove && this.drag)) this.simulate(nodes, cx, cy, s, spaceLabels);
    for (const n of nodes) n.el.setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`);
    this.drawEdges();
    if (this.locked || this.picking || ((this.still || this.paused) && this.heat <= 0.02 && !this.drag)) { this.running = false; return; }
    if (document.hidden) { this.running = false; document.addEventListener('visibilitychange', () => this.start(), { once: true }); return; }
    if (nodes.length > 60 && !this.drag) setTimeout(() => requestAnimationFrame(() => this.step()), 40);
    else requestAnimationFrame(() => this.step());
  }

  simulate(nodes, cx, cy, s, spaceLabels) {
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
        if (spaceLabels && !n.slot && !m.slot && Math.abs(ex) < n.labelHalfWidth + m.labelHalfWidth + 4 && Math.abs(ey) < 21) {
          const direction = Math.sign(ey) || (n.path < m.path ? -1 : 1);
          fy += direction * (21 - Math.abs(ey)) * .18;
        }
      }
      // Leave space for the topic's labels as the rest of the graph settles.
      if (!n.slot) for (const box of this.topicBounds) {
        const left = box.left - n.labelHalfWidth, right = box.right + n.labelHalfWidth;
        const top = box.top - 24, bottom = box.bottom + 12;
        if (n.x <= left || n.x >= right || n.y <= top || n.y >= bottom) continue;
        const dx = n.x - left < right - n.x ? left - n.x : right - n.x;
        const dy = n.y - top < bottom - n.y ? top - n.y : bottom - n.y;
        if (Math.abs(dx) < Math.abs(dy) && n.x + dx > 20 && n.x + dx < this.w - 20) fx += dx * .09;
        else fy += dy * .09;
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
        if (n.slot) {
          n.fx = (n.slot.x - n.x) * .10;
          n.fy = (n.slot.y - n.y) * .10;
        }
        const drift = n.slot || this.still || this.paused ? 0 : 0.016;
        n.vx = (n.vx + n.fx) * 0.86 + Math.cos(this.tick * 0.006 + n.phase) * drift;
        n.vy = (n.vy + n.fy) * 0.86 + Math.sin(this.tick * 0.007 + n.phase * 1.7) * drift;
        n.x += n.vx; n.y += n.vy;
      }
      n.x = Math.min(this.w - 24, Math.max(24, n.x)); n.y = Math.min(this.h - 30, Math.max(20, n.y));
    }
  }

  drawEdges() {
    const spokes = [], links = [], selected = [], cross = [];
    const inspected = this.focusedMember || this.hoveredMember || this.highlightedPage;
    for (const [a, b] of this.edges) {
      const p = this.point(a), q = this.point(b);
      const index = a === 'README.md' || b === 'README.md';
      const hasMember = this.members.has(a) || this.members.has(b);
      // The topic already connects its members to the hub.
      if (index && (this.parents.has(a) || this.parents.has(b) || (!this.locked && hasMember))) continue;
      const membership = p.el?.dataset.kind === 'topic' || q.el?.dataset.kind === 'topic';
      const lateral = this.locked ? this.parents.get(a) !== b && this.parents.get(b) !== a : hasMember && !membership;
      const group = index ? spokes : lateral ? cross : links;
      let curve = 'L';
      if (this.locked && group === cross) {
        const midX = (p.x + q.x) / 2, midY = (p.y + q.y) / 2;
        const bend = Math.min(150, Math.hypot(q.x - p.x, q.y - p.y) * .32);
        const horizontal = Math.abs(q.x - p.x) > Math.abs(q.y - p.y);
        curve = horizontal ? `Q${midX} ${midY + (midY < this.h / 2 ? -bend : bend)} `
          : `Q${midX + (midX < this.center ? bend : -bend)} ${midY} `;
      }
      const segment = `M${p.x.toFixed(1)} ${p.y.toFixed(1)}${curve}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
      group.push(segment);
      if (a === inspected || b === inspected) selected.push(segment);
    }
    this.selectedLinks.setAttribute('d', selected.join(''));
    this.spokes.setAttribute('d', spokes.join(''));
    this.crossLinks.setAttribute('d', cross.join(''));
    this.links.setAttribute('d', links.join(''));
  }
}
