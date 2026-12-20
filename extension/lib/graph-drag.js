import { svg } from './mark.js';

// Keep the layout still while aiming. The preview follows the pointer without
// moving the actual dot or its descendants until the drop is accepted.
export function branchDrag(graph, node, event) {
  const { host, root, parents } = graph;
  const child = node.path;
  const previous = parents.get(child);
  const hub = { path: 'README.md', el: graph.hub };
  const preview = svg('g', { class: 'branch-drag', 'aria-hidden': 'true' }, root);
  const line = svg('line', { x1: node.x, y1: node.y }, preview);
  const ghost = svg('circle', { r: 7 }, preview);
  const hint = document.createElement('span');
  hint.className = 'drop-hint';
  host.append(hint);
  node.el.classList.add('moving');
  root.classList.add('is-moving');
  const label = n => n.captionText || graph.noteTitle(n.path);
  let frame, target, blocked, x, y;
  function update() {
    cancelAnimationFrame(frame);
    const viewport = host.getBoundingClientRect();
    const inside = x >= viewport.left && x < viewport.right && y >= viewport.top && y < viewport.bottom;
    if (inside && graph.locked) {
      const before = [host.scrollLeft, host.scrollTop];
      const speed = (p, min, max) => p < min + 24 ? -9 : p > max - 24 ? 9 : 0;
      host.scrollBy(speed(x, viewport.left, viewport.right), speed(y, viewport.top, viewport.bottom));
      if (before[0] !== host.scrollLeft || before[1] !== host.scrollTop) frame = requestAnimationFrame(update);
    }
    const point = new DOMPoint(x, y).matrixTransform(root.getScreenCTM().inverse());
    line.setAttribute('x2', point.x);
    line.setAttribute('y2', point.y);
    ghost.setAttribute('cx', point.x);
    ghost.setAttribute('cy', point.y);
    const hit = inside ? document.elementFromPoint(x, y) : null;
    const element = hit?.closest('.node, .hub');
    const next = element === graph.hub ? hub : graph.nodes.get(element?.dataset.path);
    showTarget(next === node ? null : next);
  }
  function showTarget(next) {
    if (next !== target) {
      target?.el.classList.remove('drop-target', 'drop-blocked');
      target = next;
      blocked = '';
      if (target) {
        if (target.path === (previous || 'README.md')) blocked = 'Already here';
        for (let p = target.path; p; p = parents.get(p)) {
          if (p === child) { blocked = 'That move would create a loop'; break; }
        }
        target.el.classList.add(blocked ? 'drop-blocked' : 'drop-target');
      }
    }
    hint.textContent = blocked || (target ? target === hub ? 'Move to Brain' : 'Move under ' + label(target) : 'Drop on a dot to move');
    hint.classList.toggle('blocked', Boolean(blocked));
    hint.style.left = Math.max(8, Math.min(x - hint.offsetWidth / 2, innerWidth - hint.offsetWidth - 8)) + 'px';
    hint.style.top = (y < 62 ? y + 22 : y - 52) + 'px';
  }
  function move(e) {
    x = e.clientX; y = e.clientY;
    update();
  }
  move(event);
  return { move, finish(e) {
    if (e && (e.clientX !== x || e.clientY !== y)) move(e);
    cancelAnimationFrame(frame);
    target?.el.classList.remove('drop-target', 'drop-blocked');
    node.el.classList.remove('moving');
    root.classList.remove('is-moving');
    preview.remove();
    hint.remove();
    if (!e || blocked) return;
    if (target) graph.onMove(child, target.path, previous);
    else if (!graph.locked && host.contains(document.elementFromPoint(x, y))) graph.position(node, e);
  } };
}
