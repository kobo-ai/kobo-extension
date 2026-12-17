// Allocate independent bands for whole subtrees. Depth changes canvas width,
// never the Markdown path. The parent map is acyclic, unlike the visible links.
export function lockedLayout(nodes, parents, width, height, measure = () => 145) {
  const children = new Map([...nodes.keys()].sort().map(p => [p, []]));
  for (const path of children.keys()) children.get(parents.get(path))?.push(path);
  const roots = [...children.keys()].filter(p => !parents.has(p));
  const order = [...roots];
  const depths = new Map(roots.map(p => [p, 1]));
  for (const p of order) {
    for (const child of children.get(p)) {
      depths.set(child, depths.get(p) + 1);
      order.push(child);
    }
  }
  const size = new Map();
  for (const p of order.reverse()) {
    const total = children.get(p).reduce((sum, child) => sum + size.get(child), 0);
    size.set(p, parents.has(p) ? Math.max(1, total) : Math.max(2, 1 + total));
  }
  const columns = [[], []], rows = [0, 0];
  for (const root of roots.sort((a,b) => size.get(b) - size.get(a))) {
    const side = rows[0] <= rows[1] ? 0 : 1;
    columns[side].push(root);
    rows[side] += size.get(root);
  }
  const h = Math.max(height, Math.max(...rows) * 46 + 40);
  const deep = [...depths.values()].some(d => d > 2);
  const inner = deep ? 118 : Math.min(156, width * .16);
  const step = deep ? 108 : Math.min(116, width * .103);
  const slots = new Map();
  let left = 0, right = 0;
  columns.forEach((column, side) => {
    const sign = side ? 1 : -1;
    const gap = Math.min(51, (h - 40) / Math.max(1, rows[side]));
    let top = (h - rows[side] * gap) / 2;
    const queue = [];
    for (const root of column) {
      queue.push([root, top + gap * size.get(root) / 2]);
      top += gap * size.get(root);
    }
    for (const [path, y] of queue) {
      const depth = depths.get(path);
      const members = children.get(path);
      const leaf = depth > 1 && !members.length;
      const offset = inner + (depth - 1) * step;
      const labelWidth = deep ? (leaf ? Math.min(174, measure(path) + 14) : step - 4)
        : leaf ? width / 2 - offset - 22 : Math.min(160, width * .24);
      const span = deep ? offset + (leaf ? labelWidth + 18 : step / 2 + 8) : width / 2;
      if (side) right = Math.max(right, span); else left = Math.max(left, span);
      slots.set(path, { x: sign * offset, y, depth, outward: leaf ? sign : 0,
        labelWidth });
      let cursor = y - members.reduce((sum, p) => sum + size.get(p), 0) * gap / 2;
      for (const child of members) {
        queue.push([child, cursor + gap * size.get(child) / 2]);
        cursor += gap * size.get(child);
      }
    }
  });
  if (left + right < width) {
    left = Math.max(left, Math.min(width / 2, width - right));
    right = width - left;
  }
  for (const slot of slots.values()) slot.x += left;
  return { slots, height: h, width: left + right, center: left };
}
